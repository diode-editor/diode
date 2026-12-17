import { afterEach, describe, expect, it, vi } from "vitest";

import {
    createAuthenticationTestSink,
    type IAuthenticationTestSink,
    type IScopedStateStore,
    openForever,
} from "../../../../../TestUtils/authentication.ts";
import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";

const PROVIDER = "test.authProvider";
const CONSUMER = "test.authConsumer";

interface IStarted {
    readonly harness: IExtensionHarness;
    readonly auth: IAuthenticationTestSink;
}

const started: IExtensionHarness[] = [];

afterEach(async () => {
    for (const harness of started.splice(0)) await harness.dispose();
});

/** The provider starts only on `onAuthenticationRequest:<id>`; the consumer is eager. */
async function start(state?: IScopedStateStore): Promise<IStarted> {
    const auth = createAuthenticationTestSink({ state, displayNames: { [CONSUMER]: "Auth Consumer" } });
    auth.service.setDeclaredProviders([
        { id: "test.auth", label: "Test Auth" },
        { id: "test.multi", label: "Test Multi" },
    ]);
    const harness = await createExtensionTestHarness({
        extensions: [
            {
                ...extensionFixture(PROVIDER, "authProvider.cjs"),
                activationEvents: ["onAuthenticationRequest:test.auth", "onAuthenticationRequest:test.multi"],
            },
            extensionFixture(CONSUMER, "authConsumer.cjs"),
        ],
        authenticationSink: auth.sink,
    });
    started.push(harness);
    auth.service.setActivator((event) => harness.host.activateByEvent(event));
    return { harness, auth };
}

function getSession(
    harness: IExtensionHarness,
    providerId: string,
    scopes: string[],
    options?: object,
): Promise<unknown> {
    return Promise.resolve(harness.commandRegistry.execute(`${CONSUMER}.getSession`, providerId, scopes, options));
}

describe("ExtensionHost — vscode.authentication between a provider extension and a consumer", () => {
    it("createIfNone: the provider starts on demand, Allow signs in, the next request is silent", async () => {
        const { harness, auth } = await start();
        expect(harness.host.hasExtension(PROVIDER)).toBe(false);

        await expect(getSession(harness, "test.auth", ["read"], { createIfNone: true })).resolves.toEqual({
            account: "alice",
            token: "token-alice",
        });
        expect(harness.host.hasExtension(PROVIDER)).toBe(true);
        expect(auth.ui.prompts).toEqual([
            {
                severity: "info",
                message: "The extension 'Auth Consumer' wants to sign in using Test Auth.",
                detail: undefined,
                buttons: ["Allow", "Cancel"],
            },
        ]);

        await expect(getSession(harness, "test.auth", ["read"], { createIfNone: true })).resolves.toEqual({
            account: "alice",
            token: "token-alice",
        });
        await expect(getSession(harness, "test.auth", ["read"])).resolves.toEqual({
            account: "alice",
            token: "token-alice",
        });
        expect(auth.ui.prompts).toHaveLength(1);
        expect(auth.access.isAccessAllowed("test.auth", "alice", CONSUMER)).toBe(true);
        expect(auth.access.getAccountPreference(CONSUMER, "test.auth")).toBe("alice");
    });

    it("Cancel rejects with upstream's text; silent without a session is undefined", async () => {
        const { harness, auth } = await start();
        auth.ui.onPrompt = () => 1;
        await expect(getSession(harness, "test.auth", [], { createIfNone: true })).resolves.toEqual({
            error: "User did not consent to login.",
        });
        await expect(getSession(harness, "test.auth", [], { silent: true })).resolves.toBeNull();
        await expect(getSession(harness, "test.auth", [])).resolves.toBeNull();
    });

    it("the stored access outlives the restart: the provider's own session comes back without a prompt", async () => {
        const first = await start();
        await getSession(first.harness, "test.auth", [], { createIfNone: true });
        await first.harness.dispose();
        started.splice(0);

        const second = await start(first.auth.state);
        await second.harness.host.activateByEvent("onAuthenticationRequest:test.auth");
        // The provider keeps its tokens itself (`context.secrets` in real ones).
        await second.harness.commandRegistry.execute(`${PROVIDER}.seed`, "test.auth", "alice", []);
        await expect(getSession(second.harness, "test.auth", [], { createIfNone: true })).resolves.toEqual({
            account: "alice",
            token: "token-alice",
        });
        expect(second.auth.ui.prompts).toEqual([]);
    });

    it("several accounts: the pick lists them and Sign in to another account; Escape is no consent", async () => {
        const { harness, auth } = await start();
        await harness.host.activateByEvent("onAuthenticationRequest:test.multi");
        await harness.commandRegistry.execute(`${PROVIDER}.seed`, "test.multi", "bob", []);
        await harness.commandRegistry.execute(`${PROVIDER}.seed`, "test.multi", "carol", []);

        await expect(getSession(harness, "test.multi", [], { createIfNone: true })).resolves.toEqual({
            error: "User did not consent to account access",
        });
        expect(auth.ui.picks).toEqual([
            {
                title: "The extension 'Auth Consumer' wants to access a Test Multi account",
                placeholder: "Select an account for 'Auth Consumer' to use or Esc to cancel",
                items: ["bob", "carol", "Sign in to another account"],
            },
        ]);

        auth.ui.onPick = () => 1;
        await expect(getSession(harness, "test.multi", [], { createIfNone: true })).resolves.toEqual({
            account: "carol",
            token: "token-carol",
        });
        // The preferred account answers silently from now on.
        await expect(getSession(harness, "test.multi", [], { silent: true })).resolves.toEqual({
            account: "carol",
            token: "token-carol",
        });

        auth.ui.onPick = () => 2;
        await harness.commandRegistry.execute(`${PROVIDER}.setNext`, "dave");
        await expect(
            getSession(harness, "test.multi", [], { createIfNone: true, clearSessionPreference: true }),
        ).resolves.toEqual({ account: "dave", token: "token-dave" });
        expect(auth.access.getAccountPreference(CONSUMER, "test.multi")).toBe("dave");
    });

    it("forceNewSession asks to sign in again; detail and Learn more come from the options", async () => {
        const { harness, auth } = await start();
        await getSession(harness, "test.auth", [], { createIfNone: true });
        const answers = [1, 0, 0];
        auth.ui.onPrompt = () => answers.shift();
        await harness.commandRegistry.execute(`${PROVIDER}.setNext`, "erin");

        await expect(
            getSession(harness, "test.auth", [], {
                forceNewSession: { detail: "The token expired.", learnMore: "https://example.com/why" },
            }),
        ).resolves.toEqual({ account: "erin", token: "token-erin" });
        expect(auth.ui.prompts.slice(1)).toEqual([
            {
                severity: "info",
                message: "The extension 'Auth Consumer' wants you to sign in again using Test Auth.",
                detail: "The token expired.",
                buttons: ["Allow", "Learn more", "Cancel"],
            },
            expect.objectContaining({ buttons: ["Allow", "Learn more", "Cancel"] }),
            // The preferred account was asked for, another one signed in.
            {
                severity: "warn",
                message: "Incorrect account detected",
                detail: "The chosen account, erin, does not match the requested account, alice.",
                buttons: ["Keep erin", "Login with alice", "Cancel"],
            },
        ]);
        expect(auth.ui.opened).toEqual(["https://example.com/why"]);
    });

    it("invalid option combinations and a challenge request reject with upstream's texts", async () => {
        const { harness } = await start();
        await expect(getSession(harness, "test.auth", [], { createIfNone: true, silent: true })).resolves.toEqual({
            error: "Invalid combination of options. Please remove one of the following: createIfNone, silent",
        });
        await expect(getSession(harness, "test.auth", [], { forceNewSession: true, silent: true })).resolves.toEqual({
            error: "Invalid combination of options. Please remove one of the following: forceNewSession, silent",
        });
        await expect(
            getSession(harness, "test.auth", [], { forceNewSession: true, createIfNone: true }),
        ).resolves.toEqual({
            error: "Invalid combination of options. Please remove one of the following: forceNewSession, createIfNone",
        });
        await expect(
            harness.commandRegistry.execute(`${CONSUMER}.getSession`, "test.auth", { wwwAuthenticate: "Bearer" }),
        ).resolves.toEqual({
            error: "The authentication provider 'test.auth' does not support getting sessions from challenges.",
        });
    });

    it("a provider nobody declares or registers rejects at once: vscode-buf asks `github` under a 5 s fetch timeout", async () => {
        const { harness } = await start();
        const begin = performance.now();
        await expect(getSession(harness, "github", [], { createIfNone: false })).resolves.toEqual({
            error: "No authentication provider 'github' is currently registered.",
        });
        expect(performance.now() - begin).toBeLessThan(2000);
    });

    it("a provider failure reaches the consumer as its own text", async () => {
        const { harness } = await start();
        await harness.host.activateByEvent("onAuthenticationRequest:test.auth");
        await harness.commandRegistry.execute(`${PROVIDER}.setNext`, "throw");
        await expect(getSession(harness, "test.auth", [], { createIfNone: true })).resolves.toEqual({
            error: "the provider failed to sign in",
        });
    });

    it("equal concurrent requests share one prompt and one session", async () => {
        const { harness, auth } = await start();
        await expect(harness.commandRegistry.execute(`${CONSUMER}.twice`, "test.auth")).resolves.toBe(true);
        expect(auth.ui.prompts).toHaveLength(1);
    });

    it("getAccounts lists the provider's accounts; session changes and access grants reach the consumer", async () => {
        const { harness } = await start();
        await harness.host.activateByEvent("onAuthenticationRequest:test.multi");
        await harness.commandRegistry.execute(`${PROVIDER}.seed`, "test.multi", "bob", ["a"]);
        await harness.commandRegistry.execute(`${PROVIDER}.seed`, "test.multi", "bob", ["b"]);
        await harness.commandRegistry.execute(`${PROVIDER}.seed`, "test.multi", "carol", []);
        await expect(harness.commandRegistry.execute(`${CONSUMER}.getAccounts`, "test.multi")).resolves.toEqual([
            "bob",
            "carol",
        ]);

        await harness.commandRegistry.execute(`${PROVIDER}.fireChange`, "test.multi");
        await vi.waitFor(async () => {
            expect(await harness.commandRegistry.execute(`${CONSUMER}.events`)).toEqual(["test.multi/Test Multi"]);
        });
        // Allow grants access to the new account and prefers it: upstream fires the event for both.
        await getSession(harness, "test.auth", [], { createIfNone: true });
        await vi.waitFor(async () => {
            expect(await harness.commandRegistry.execute(`${CONSUMER}.events`)).toEqual([
                "test.multi/Test Multi",
                "test.auth/Test Auth",
                "test.auth/Test Auth",
                "test.auth/Test Auth",
            ]);
        });
    });

    it("signing out: the host's removeSession reaches the provider, its `removed` reaches the consumer", async () => {
        const { harness, auth } = await start();
        await expect(getSession(harness, "test.auth", [], { createIfNone: true })).resolves.toMatchObject({
            account: "alice",
        });
        const [session] = await auth.service.getSessions("test.auth");
        const before = ((await harness.commandRegistry.execute(`${CONSUMER}.events`)) as string[]).length;

        await auth.service.removeSession("test.auth", session.id);
        await vi.waitFor(async () => {
            expect(((await harness.commandRegistry.execute(`${CONSUMER}.events`)) as string[]).length).toBe(before + 1);
        });
        await expect(auth.service.getSessions("test.auth")).resolves.toEqual([]);
        await expect(getSession(harness, "test.auth", [], { silent: true })).resolves.toBeNull();

        await harness.commandRegistry.execute(`${PROVIDER}.setNext`, "throw");
        await getSession(harness, "test.multi", [], { silent: true });
        await harness.commandRegistry.execute(`${PROVIDER}.seed`, "test.multi", "bob", []);
        const [bob] = await auth.service.getSessions("test.multi");
        await expect(auth.service.removeSession("test.multi", bob.id)).rejects.toThrow(
            "the provider failed to sign out",
        );
    });

    it("a new account preference reaches only the extension it is for", async () => {
        const { harness, auth } = await start();
        await harness.host.activateByEvent("onAuthenticationRequest:test.auth");
        auth.access.updateAccountPreference("other.extension", "test.auth", "alice");
        auth.access.updateAccountPreference(CONSUMER, "test.auth", "alice");
        await vi.waitFor(async () => {
            expect(await harness.commandRegistry.execute(`${CONSUMER}.events`)).toEqual(["test.auth/Test Auth"]);
        });
        // Both notifications went out in order: the consumer's arrived, the other one was filtered out.
        await harness.commandRegistry.execute(`${PROVIDER}.fireChange`, "test.auth");
        await vi.waitFor(async () => {
            expect(await harness.commandRegistry.execute(`${CONSUMER}.events`)).toHaveLength(2);
        });
        expect(await harness.commandRegistry.execute(`${CONSUMER}.events`)).toEqual([
            "test.auth/Test Auth",
            "test.auth/Test Auth",
        ]);
    });

    it("a second provider with the same id does not replace the first", async () => {
        const { harness, auth } = await start();
        await getSession(harness, "test.auth", [], { createIfNone: true });
        await harness.commandRegistry.execute(`${PROVIDER}.registerAgain`);
        expect(auth.service.getProvider("test.auth").label).toBe("Test Auth");
        await expect(getSession(harness, "test.auth", [])).resolves.toEqual({ account: "alice", token: "token-alice" });
    });

    it("the subprocess dying closes the open prompt and drops its providers", async () => {
        const { harness, auth } = await start();
        await harness.host.activateByEvent("onAuthenticationRequest:test.auth");
        let closed = false;
        auth.ui.onPrompt = (_prompt, token) => {
            token.onCancellationRequested(() => {
                closed = true;
            });
            return openForever();
        };
        const pending = getSession(harness, "test.auth", [], { createIfNone: true }).catch(() => "died");
        await vi.waitFor(() => {
            expect(auth.ui.prompts).toHaveLength(1);
        });
        void Promise.resolve(harness.commandRegistry.execute(`${CONSUMER}.exit`)).catch(() => undefined);
        await vi.waitFor(() => {
            expect(closed).toBe(true);
            expect(auth.service.isAuthenticationProviderRegistered("test.auth")).toBe(false);
        });
        await pending;
    });

    it("a passive getSession leaves a sign-in request; signing in through it reaches the consumer", async () => {
        const { harness, auth } = await start();
        await expect(getSession(harness, "test.auth", ["read"])).resolves.toBeNull();
        await expect(getSession(harness, "test.auth", ["read"])).resolves.toBeNull();
        expect(auth.requests.requests.map((r) => r.label)).toEqual(["Sign in with Test Auth to use Auth Consumer (1)"]);

        await auth.requests.requests[0]?.run();
        // The provider's own `added` event settles the request.
        await vi.waitFor(() => {
            expect(auth.requests.requests).toEqual([]);
        });
        await vi.waitFor(async () => {
            expect(await harness.commandRegistry.execute(`${CONSUMER}.events`)).toContain("test.auth/Test Auth");
        });
        await expect(getSession(harness, "test.auth", ["read"])).resolves.toEqual({
            account: "alice",
            token: "token-alice",
        });
        expect(auth.ui.prompts).toEqual([]);
    });

    it("a session the consumer may not use: Grant access asks, Allow hands it over", async () => {
        const { harness, auth } = await start();
        await harness.host.activateByEvent("onAuthenticationRequest:test.auth");
        await harness.commandRegistry.execute(`${PROVIDER}.seed`, "test.auth", "demo", ["read"]);
        await expect(getSession(harness, "test.auth", ["read"])).resolves.toBeNull();
        expect(auth.requests.requests.map((r) => r.label)).toEqual([
            "Grant access to Test Auth for Auth Consumer... (1)",
        ]);

        await auth.requests.requests[0]?.run();
        expect(auth.ui.prompts.map((p) => p.message)).toEqual([
            "The extension 'Auth Consumer' wants to access the Test Auth account 'demo'.",
        ]);
        expect(auth.requests.requests).toEqual([]);
        await expect(getSession(harness, "test.auth", ["read"])).resolves.toEqual({
            account: "demo",
            token: "token-demo",
        });
    });

    it("the subprocess dying takes the requests of its providers away", async () => {
        const { harness, auth } = await start();
        await getSession(harness, "test.auth", ["read"]);
        expect(auth.requests.requests).toHaveLength(1);
        void Promise.resolve(harness.commandRegistry.execute(`${CONSUMER}.exit`)).catch(() => undefined);
        await vi.waitFor(() => {
            expect(auth.requests.requests).toEqual([]);
        });
    });
});
