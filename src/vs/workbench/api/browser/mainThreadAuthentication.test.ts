import { describe, expect, it, vi } from "vitest";

import { createAuthenticationTestSink } from "../../../../TestUtils/authentication.ts";
import { CancellationTokenNone, CancellationTokenSource } from "../../../base/common/cancellation.ts";
import type { AuthenticationSession } from "../../services/authentication/common/authentication.ts";
import type {
    IWireAuthenticationGetSessionOptions,
    IWireAuthenticationSessionAccount,
} from "../common/authenticationWireTypes.ts";
import type { IExtensionAuthenticationProviderProxy } from "../common/iExtensionAuthenticationSink.ts";

const EXT = "pub.ext";

function session(label: string, scopes: string[] = []): AuthenticationSession {
    return { id: `${label}-${scopes.join(",")}`, accessToken: `t-${label}`, account: { id: label, label }, scopes };
}

/** An in-memory provider: `createSession` signs in to `next` (or the requested account when `next` is undefined). */
function memoryProvider(initial: AuthenticationSession[] = []) {
    const sessions = [...initial];
    const state = { next: "new" as string | undefined };
    const proxy: IExtensionAuthenticationProviderProxy = {
        getSessions: vi.fn(
            (scopes: readonly string[] | undefined, account: IWireAuthenticationSessionAccount | undefined) =>
                Promise.resolve(
                    sessions.filter(
                        (s) =>
                            (account === undefined || s.account.label === account.label) &&
                            (scopes === undefined || scopes.every((scope) => s.scopes.includes(scope))),
                    ),
                ),
        ),
        createSession: vi.fn((scopes: readonly string[], account: IWireAuthenticationSessionAccount | undefined) => {
            const created = session(state.next ?? account?.label ?? "anon", [...scopes]);
            sessions.push(created);
            return Promise.resolve(created);
        }),
        removeSession: vi.fn((sessionId: string) => {
            sessions.splice(
                sessions.findIndex((s) => s.id === sessionId),
                1,
            );
            return Promise.resolve();
        }),
    };
    return { proxy, sessions, state };
}

function setup(options: { multi?: boolean; sessions?: AuthenticationSession[]; declared?: boolean } = {}) {
    const logger = { warn: vi.fn() };
    const auth = createAuthenticationTestSink({ displayNames: { [EXT]: "The Ext" }, logger: logger as never });
    if (options.declared === true) auth.service.setDeclaredProviders([{ id: "p", label: "P" }]);
    const provider = memoryProvider(options.sessions);
    auth.sink.registerProvider(
        { id: "p", label: "P", supportsMultipleAccounts: options.multi === true },
        provider.proxy,
    );
    const get = (options: IWireAuthenticationGetSessionOptions = {}, scopes: string[] = []) =>
        auth.sink.getSession({ providerId: "p", scopes, extensionId: EXT, options }, CancellationTokenNone);
    return { ...auth, provider, logger, get };
}

describe("MainThreadAuthentication — upstream's doGetSession", () => {
    it("a provider missing from contributes.authentication registers with upstream's warning; a declared one is quiet", () => {
        expect(setup().logger.warn).toHaveBeenCalledExactlyOnceWith(
            "Authentication provider p was not declared in the Extension Manifest.",
        );
        expect(setup({ declared: true }).logger.warn).not.toHaveBeenCalled();

        const warn = vi.fn();
        const other = createAuthenticationTestSink({ logger: { warn } as never });
        other.service.setDeclaredProviders([{ id: "q", label: "Q" }]);
        other.sink.registerProvider({ id: "p", label: "P", supportsMultipleAccounts: false }, memoryProvider().proxy);
        expect(warn).toHaveBeenCalledExactlyOnceWith(
            "Authentication provider p was not declared in the Extension Manifest.",
        );
    });

    it("single-account provider: an existing session needs consent once, then comes silently", async () => {
        const { get, ui } = setup({ sessions: [session("alice")] });
        await expect(get()).resolves.toBeUndefined();
        await expect(get({ createIfNone: true })).resolves.toEqual(session("alice"));
        expect(ui.prompts).toHaveLength(1);
        await expect(get({ silent: true })).resolves.toEqual(session("alice"));
    });

    it("every session handed out counts as a use of its account, under the extension's name; none, no use", async () => {
        const { get, usage, ui } = setup({ sessions: [session("alice")] });
        await expect(get({ silent: true })).resolves.toBeUndefined();
        expect(usage.readAccountUsages("p", "alice")).toEqual([]);
        await get({ createIfNone: true });
        expect(ui.prompts).toHaveLength(1);
        await expect(get({ silent: true })).resolves.toEqual(session("alice"));
        expect(usage.readAccountUsages("p", "alice")).toEqual([
            { extensionId: EXT, extensionName: "The Ext", scopes: [], lastUsed: expect.any(Number) as number },
        ]);
    });

    it("a new account preference reaches only its extension; one of a provider gone meanwhile reaches nobody", () => {
        const { sink, access } = setup();
        const listener = vi.fn();
        sink.onDidChangeSessions(listener);
        access.updateAccountPreference("Pub.Ext", "p", "alice");
        access.updateAccountPreference(EXT, "gone", "alice");
        expect(listener.mock.calls).toEqual([[{ id: "p", label: "P", extensionIds: [EXT] }]]);
    });

    it("removeSession of a registered provider goes to the extension's provider", async () => {
        const { service, provider } = setup({ sessions: [session("alice")] });
        await service.removeSession("p", "alice-");
        expect(provider.proxy.removeSession).toHaveBeenCalledExactlyOnceWith("alice-");
    });

    it("a denied extension is asked again on createIfNone", async () => {
        const { get, ui, access } = setup({ sessions: [session("alice")] });
        access.updateAllowedExtensions("p", "alice", [{ id: EXT, name: "The Ext", allowed: false }]);
        await expect(get({ createIfNone: { detail: "why" } })).resolves.toEqual(session("alice"));
        expect(ui.prompts[0]).toMatchObject({ detail: "why", buttons: ["Allow", "Cancel"] });
        expect(access.isAccessAllowed("p", "alice", EXT)).toBe(true);
    });

    it("silent: without a preference, the only session the extension may use; two such are undefined", async () => {
        const { get, access } = setup({ multi: true, sessions: [session("alice"), session("bob")] });
        access.updateAllowedExtensions("p", "alice", [{ id: EXT, name: "The Ext", allowed: true }]);
        await expect(get({ silent: true })).resolves.toEqual(session("alice"));
        access.updateAllowedExtensions("p", "bob", [{ id: EXT, name: "The Ext", allowed: true }]);
        await expect(get({ silent: true })).resolves.toBeUndefined();
        access.updateAccountPreference(EXT, "p", "bob");
        await expect(get({ silent: true })).resolves.toEqual(session("bob"));
    });

    it("options.account wins over the preference and skips the pick", async () => {
        const { get, ui, access, provider } = setup({ multi: true, sessions: [session("alice"), session("bob")] });
        access.updateAccountPreference(EXT, "p", "alice");
        await expect(get({ createIfNone: true, account: { id: "bob", label: "bob" } })).resolves.toEqual(
            session("bob"),
        );
        expect(ui.picks).toEqual([]);
        expect(provider.proxy.getSessions).toHaveBeenLastCalledWith(
            [],
            { id: "bob", label: "bob" },
            CancellationTokenNone,
        );
    });

    it("the pick offers accounts without a session for these scopes; picking one signs in to it", async () => {
        const { get, ui, provider } = setup({
            multi: true,
            sessions: [session("alice", ["a"]), session("bob", ["b"])],
        });
        provider.state.next = undefined;
        ui.onPick = () => 1;
        await expect(get({ createIfNone: true }, ["a"])).resolves.toEqual(session("bob", ["a"]));
        expect(ui.picks[0].items).toEqual(["alice", "bob", "Sign in to another account"]);
        expect(provider.proxy.createSession).toHaveBeenCalledWith(
            ["a"],
            { id: "bob", label: "bob" },
            CancellationTokenNone,
        );
    });

    it("Login with the requested account signs in again; Cancel of that question is a cancellation", async () => {
        const { get, ui, provider } = setup({ sessions: [] });
        const accounts = ["wrong", "alice"];
        provider.proxy.createSession = vi.fn((scopes: readonly string[]) =>
            Promise.resolve(session(accounts.shift() ?? "none", [...scopes])),
        );
        const answers = [0, 1];
        ui.onPrompt = () => answers.shift();
        await expect(get({ createIfNone: true, account: { id: "alice", label: "alice" } })).resolves.toEqual(
            session("alice"),
        );
        expect(ui.prompts[1].buttons).toEqual(["Keep wrong", "Login with alice", "Cancel"]);
        expect(provider.proxy.createSession).toHaveBeenCalledTimes(2);

        accounts.push("wrong");
        const cancel = [0, 2];
        ui.onPrompt = () => cancel.shift();
        await expect(get({ forceNewSession: true, account: { id: "alice", label: "alice" } })).rejects.toThrow(
            "Canceled",
        );
    });

    it("Escape on the login prompt is no consent; Learn more opens the link and asks again", async () => {
        const { get, ui } = setup();
        ui.onPrompt = () => undefined;
        await expect(get({ createIfNone: true })).rejects.toThrow("User did not consent to login.");

        const answers = [1, 1, 2];
        ui.onPrompt = () => answers.shift();
        await expect(get({ createIfNone: { learnMore: "https://x.test/" } })).rejects.toThrow(
            "User did not consent to login.",
        );
        expect(ui.opened).toEqual(["https://x.test/", "https://x.test/"]);
    });

    it("didChangeSessions of a known provider fires with its label and the provider's event; an unknown one is ignored", () => {
        const { sink, service } = setup();
        const listener = vi.fn();
        const serviceListener = vi.fn();
        sink.onDidChangeSessions(listener);
        service.onDidChangeSessions(serviceListener);
        sink.didChangeSessions({ id: "p", added: [session("a")], removed: [] });
        sink.didChangeSessions({ id: "unknown", added: [], removed: [] });
        expect(listener).toHaveBeenCalledExactlyOnceWith({ id: "p", label: "P" });
        expect(serviceListener).toHaveBeenCalledExactlyOnceWith({
            providerId: "p",
            label: "P",
            event: { added: [session("a")], removed: [] },
        });
    });

    it("an access change fires with the provider's label, or the account when the provider is gone", () => {
        const { sink, access, service } = setup();
        const listener = vi.fn();
        const serviceListener = vi.fn();
        sink.onDidChangeSessions(listener);
        service.onDidChangeSessions(serviceListener);
        access.updateAllowedExtensions("p", "alice", [{ id: EXT, name: "The Ext", allowed: true }]);
        access.updateAllowedExtensions("gone", "bob", [{ id: EXT, name: "The Ext", allowed: true }]);
        expect(listener.mock.calls).toEqual([[{ id: "p", label: "P" }], [{ id: "gone", label: "bob" }]]);
        // As upstream: no session was added or removed.
        expect(serviceListener).toHaveBeenCalledWith({
            providerId: "p",
            label: "P",
            event: { added: [], removed: [] },
        });
    });

    it("an unknown extension is named by its id", async () => {
        const { sink, ui } = setup();
        await sink.getSession(
            { providerId: "p", scopes: [], extensionId: "x.y", options: { createIfNone: true } },
            CancellationTokenNone,
        );
        expect(ui.prompts[0].message).toBe("The extension 'x.y' wants to sign in using P.");
    });

    it("an allowed session of the requested account comes without a question, whatever the preference", async () => {
        const { get, ui, access } = setup({ multi: true, sessions: [session("alice"), session("bob")] });
        access.updateAccountPreference(EXT, "p", "alice");
        access.updateAllowedExtensions("p", "bob", [{ id: EXT, name: "The Ext", allowed: true }]);
        await expect(get({ createIfNone: true, account: { id: "bob", label: "bob" } })).resolves.toEqual(
            session("bob"),
        );
        expect(ui.prompts).toEqual([]);
    });

    it("single-account provider: an allowed session comes without a question even with no preference", async () => {
        const { get, ui, access } = setup({ sessions: [session("alice")] });
        access.updateAllowedExtensions("p", "alice", [{ id: EXT, name: "The Ext", allowed: true }]);
        await expect(get({ createIfNone: true })).resolves.toEqual(session("alice"));
        expect(ui.prompts).toEqual([]);
    });

    it("'sign in again' only when forceNewSession meets existing sessions", async () => {
        const { get, ui } = setup({ sessions: [] });
        await get({ forceNewSession: true });
        await get({ forceNewSession: true });
        const denied = setup({ sessions: [session("alice")] });
        denied.access.updateAllowedExtensions("p", "alice", [{ id: EXT, name: "The Ext", allowed: false }]);
        await denied.get({ createIfNone: true });
        expect([...ui.prompts, ...denied.ui.prompts].map((prompt) => prompt.message)).toEqual([
            "The extension 'The Ext' wants to sign in using P.",
            "The extension 'The Ext' wants you to sign in again using P.",
            "The extension 'The Ext' wants to sign in using P.",
        ]);
    });

    it("silent with a preferred account the extension may not use is undefined, not another account", async () => {
        const { get, access } = setup({ multi: true, sessions: [session("alice"), session("bob")] });
        access.updateAccountPreference(EXT, "p", "alice");
        access.updateAllowedExtensions("p", "bob", [{ id: EXT, name: "The Ext", allowed: true }]);
        await expect(get({ silent: true })).resolves.toBeUndefined();
    });

    it("a cancelled request closes the login question with a cancellation, not a refusal", async () => {
        const auth = setup();
        const source = new CancellationTokenSource();
        auth.ui.onPrompt = () => new Promise<never>(() => undefined);
        const pending = auth.sink.getSession(
            { providerId: "p", scopes: [], extensionId: EXT, options: { createIfNone: true } },
            source.token,
        );
        await vi.waitFor(() => {
            expect(auth.ui.prompts).toHaveLength(1);
        });
        source.cancel();
        await expect(pending).rejects.toThrow("Canceled");
    });

    it("with a Learn more link, Allow consents and Escape refuses without opening it", async () => {
        const { get, ui } = setup();
        ui.onPrompt = () => 0;
        await expect(get({ createIfNone: { learnMore: "https://x.test/" } })).resolves.toEqual(session("new"));
        ui.onPrompt = () => undefined;
        await expect(get({ forceNewSession: { learnMore: "https://x.test/" } })).rejects.toThrow(
            "User did not consent to login.",
        );
        expect(ui.opened).toEqual([]);
    });

    it("Cancel without a Learn more link refuses and opens nothing", async () => {
        const { get, ui } = setup();
        ui.onPrompt = () => 1;
        await expect(get({ createIfNone: true })).rejects.toThrow("User did not consent to login.");
        expect(ui.opened).toEqual([]);
    });

    it("Keep on 'Incorrect account detected' takes the account the provider signed in to", async () => {
        const { get, ui } = setup({ sessions: [] });
        const answers = [0, 0];
        ui.onPrompt = () => answers.shift();
        await expect(get({ createIfNone: true, account: { id: "alice", label: "alice" } })).resolves.toEqual(
            session("new"),
        );
        expect(ui.prompts).toHaveLength(2);
    });

    it("Escape on 'Incorrect account detected' is a cancellation", async () => {
        const { get, ui } = setup({ sessions: [] });
        const answers = [0, undefined];
        ui.onPrompt = () => answers.shift();
        await expect(get({ createIfNone: true, account: { id: "alice", label: "alice" } })).rejects.toThrow("Canceled");
    });

    it("getAccounts goes to the registry", async () => {
        const { sink } = setup({ sessions: [session("alice")] });
        await expect(sink.getAccounts("p", CancellationTokenNone)).resolves.toEqual([{ id: "alice", label: "alice" }]);
    });
});
