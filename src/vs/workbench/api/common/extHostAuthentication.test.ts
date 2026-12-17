import { describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { createAuthentication } from "./extHostAuthentication.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import { ExtensionOwner } from "./vscodeHostContext.ts";
import { buildVscodeNamespace } from "./vscodeNamespace.ts";
import { EventEmitter, Uri } from "./vscodeTypes.ts";

const SESSION = { id: "s", accessToken: "t", account: { id: "a", label: "alice" }, scopes: [] };

function setup() {
    const stub = makeStubRpc();
    const owner = new ExtensionOwner();
    const auth = createAuthentication(stub.rpc, owner);
    return { stub, owner, auth };
}

function fakeProvider() {
    const changes = new EventEmitter<vscode.AuthenticationProviderAuthenticationSessionsChangeEvent>();
    const provider = {
        onDidChangeSessions: changes.event,
        getSessions: vi.fn(() => Promise.resolve([SESSION])),
        createSession: vi.fn(() => Promise.resolve(SESSION)),
        removeSession: vi.fn(() => Promise.resolve()),
    };
    return { provider, changes };
}

describe("extHostAuthentication — the subprocess half of vscode.authentication", () => {
    it("the namespace exists on `vscode`", () => {
        const { namespace } = buildVscodeNamespace(makeStubRpc().rpc, createNodeExtHostDisk());
        expect(typeof namespace.authentication.getSession).toBe("function");
    });

    it("registering tells the host; the provider's change event follows; dispose unregisters once", () => {
        const { stub, auth } = setup();
        const { provider, changes } = fakeProvider();
        const registration = auth.registerAuthenticationProvider("p", "P", provider, {
            supportsMultipleAccounts: true,
        });
        auth.registerAuthenticationProvider("q", "Q", fakeProvider().provider);
        const session = { id: "s", accessToken: "t", account: { id: "a", label: "a" }, scopes: [] };
        changes.fire({ added: [session], removed: undefined, changed: [] });
        changes.fire({ added: undefined, removed: [session], changed: undefined });
        registration.dispose();
        registration.dispose();
        changes.fire({ added: [], removed: [], changed: [] });
        expect(stub.notifies).toEqual([
            {
                method: "authentication.registerProvider",
                params: { id: "p", label: "P", supportsMultipleAccounts: true },
            },
            {
                method: "authentication.registerProvider",
                params: { id: "q", label: "Q", supportsMultipleAccounts: false },
            },
            { method: "authentication.didChangeSessions", params: { id: "p", added: [session], removed: [] } },
            { method: "authentication.didChangeSessions", params: { id: "p", added: [], removed: [session] } },
            { method: "authentication.unregisterProvider", params: { id: "p" } },
        ]);
    });

    it("a second provider with the same id is refused with upstream's error line; its dispose keeps the first", async () => {
        const { stub, auth } = setup();
        const first = fakeProvider().provider;
        auth.registerAuthenticationProvider("p", "P", first);
        const second = auth.registerAuthenticationProvider("p", "P2", fakeProvider().provider);
        second.dispose();
        expect(stub.notifies.slice(1)).toEqual([
            {
                method: "output.append",
                params: {
                    channel: "extensions",
                    label: "Extensions",
                    level: "error",
                    value: "An authentication provider with id 'p' is already registered. The existing provider will not be replaced.",
                },
            },
        ]);
        await stub.callRequest("authentication.getSessions", { id: "p", scopes: null });
        expect(first.getSessions).toHaveBeenCalledWith(undefined, { account: undefined });
    });

    it("the host's requests reach the provider; an unknown provider or a malformed request is an error", async () => {
        const { stub, auth } = setup();
        const { provider } = fakeProvider();
        auth.registerAuthenticationProvider("p", "P", provider);
        const account = { id: "a", label: "alice" };

        await expect(
            stub.callRequest("authentication.getSessions", { id: "p", scopes: ["x"], account }),
        ).resolves.toEqual([SESSION]);
        expect(provider.getSessions).toHaveBeenCalledWith(["x"], { account });
        await expect(stub.callRequest("authentication.createSession", { id: "p", scopes: ["x"] })).resolves.toEqual(
            SESSION,
        );
        expect(provider.createSession).toHaveBeenCalledWith(["x"], { account: undefined });
        await stub.callRequest("authentication.createSession", { id: "p", scopes: ["y"], account });
        expect(provider.createSession).toHaveBeenLastCalledWith(["y"], { account });

        await expect(stub.callRequest("authentication.createSession", { id: "x", scopes: [] })).rejects.toThrow(
            "Unable to find authentication provider with handle: x",
        );
        await expect(stub.callRequest("authentication.getSessions", { id: "p" })).rejects.toThrow(
            "authentication.getSessions: malformed request",
        );
        await expect(stub.callRequest("authentication.createSession", {})).rejects.toThrow(
            "authentication.createSession: malformed request",
        );
    });

    it("the host's removeSession reaches the provider and answers once it has settled", async () => {
        const { stub, auth } = setup();
        const { provider } = fakeProvider();
        auth.registerAuthenticationProvider("p", "P", provider);
        await expect(stub.callRequest("authentication.removeSession", { id: "p", sessionId: "s" })).resolves.toBe(
            null,
        );
        expect(provider.removeSession).toHaveBeenCalledExactlyOnceWith("s");

        provider.removeSession.mockRejectedValueOnce(new Error("revoke failed"));
        await expect(stub.callRequest("authentication.removeSession", { id: "p", sessionId: "s" })).rejects.toThrow(
            "revoke failed",
        );
        await expect(stub.callRequest("authentication.removeSession", { id: "x", sessionId: "s" })).rejects.toThrow(
            "Unable to find authentication provider with handle: x",
        );
        await expect(stub.callRequest("authentication.removeSession", { id: "p" })).rejects.toThrow(
            "authentication.removeSession: malformed request",
        );
    });

    it("getSession: one request with the caller's id and the options on the wire", async () => {
        const { stub, owner, auth } = setup();
        stub.responder = (method) => (method === "authentication.getSession" ? SESSION : null);
        const session = await owner.runAs("Pub.Ext", () =>
            auth.getSession("p", ["b", "a"], {
                createIfNone: { detail: "d", learnMore: Uri.parse("https://x.test/a") } as never,
                forceNewSession: false,
                silent: false,
                clearSessionPreference: true,
                account: { id: "a", label: "alice" },
            }),
        );
        expect(session).toEqual(SESSION);
        expect(stub.requests).toStrictEqual([
            {
                method: "authentication.getSession",
                params: {
                    providerId: "p",
                    scopes: ["b", "a"],
                    extensionId: "Pub.Ext",
                    options: {
                        createIfNone: { detail: "d", learnMore: "https://x.test/a" },
                        forceNewSession: false,
                        silent: false,
                        clearSessionPreference: true,
                        account: { id: "a", label: "alice" },
                    },
                },
            },
        ]);
    });

    it("no session is undefined; interactive options without fields stay empty objects", async () => {
        const { stub, owner, auth } = setup();
        stub.responder = () => null;
        await expect(
            owner.runAs("e", () => auth.getSession("p", [], { forceNewSession: {} })),
        ).resolves.toBeUndefined();
        await expect(owner.runAs("e", () => auth.getSession("p", []))).resolves.toBeUndefined();
        expect(
            stub.requests.filter((r) => r.method === "authentication.getSession").map((r) => r.params),
        ).toStrictEqual([
            { providerId: "p", scopes: [], extensionId: "e", options: { forceNewSession: {} } },
            { providerId: "p", scopes: [], extensionId: "e", options: {} },
        ]);
    });

    it("equal concurrent requests of one extension share one host round trip; others don't", async () => {
        const { stub, owner, auth } = setup();
        stub.responder = (method) => (method === "authentication.getSession" ? SESSION : null);
        const ask = (id: string, scopes: string[], options: vscode.AuthenticationGetSessionOptions) =>
            owner.runAs(id, () => auth.getSession("p", scopes, options));
        await Promise.all([
            ask("Pub.Ext", ["a", "b"], { createIfNone: true, account: { id: "1", label: "x" } }),
            ask("pub.ext", ["b", "a"], { account: { id: "1", label: "y" }, createIfNone: true }),
            ask("pub.ext", ["a", "b"], { createIfNone: { detail: "d" } }),
            ask("pub.ext", ["a", "b"], { createIfNone: { detail: "d" } }),
            ask("pub.ext", ["a", "b"], { createIfNone: false }),
            ask("other.ext", ["a", "b"], { createIfNone: true, account: { id: "1", label: "x" } }),
            ask("pub.ext", ["a", "b"], { silent: true }),
            ask("pub.ext", ["a", "b"], { silent: false }),
        ]);
        expect(stub.requests.filter((r) => r.method === "authentication.getSession")).toHaveLength(6);
        // Settled: the next one goes to the host again.
        await ask("pub.ext", ["a", "b"], { silent: true });
        expect(stub.requests.filter((r) => r.method === "authentication.getSession")).toHaveLength(7);
    });

    it.each<
        [string, vscode.AuthenticationGetSessionOptions, string[], vscode.AuthenticationGetSessionOptions, string[]]
    >([
        ["createIfNone true and false", { createIfNone: true }, ["a"], { createIfNone: false }, ["a"]],
        ["createIfNone and forceNewSession", { createIfNone: true }, ["a"], { forceNewSession: true }, ["a"]],
        ["true and presentation options", { createIfNone: true }, ["a"], { createIfNone: {} }, ["a"]],
        ["two details", { createIfNone: { detail: "d" } }, ["a"], { createIfNone: { detail: "e" } }, ["a"]],
        [
            "two learnMore links",
            { createIfNone: { learnMore: Uri.parse("https://x.test/a") } as never },
            ["a"],
            { createIfNone: { learnMore: Uri.parse("https://x.test/b") } as never },
            ["a"],
        ],
        ["two account ids", { account: { id: "1", label: "x" } }, ["a"], { account: { id: "2", label: "x" } }, ["a"]],
        ["silent and not", { silent: true }, ["a"], { silent: false }, ["a"]],
        ["clearSessionPreference", { clearSessionPreference: true }, ["a"], {}, ["a"]],
        ["two scopes", {}, ["a"], {}, ["b"]],
        ["joined scopes", {}, ["ab"], {}, ["a", "b"]],
    ])(
        "concurrent requests that differ in %s are not merged",
        async (_name, first, firstScopes, second, secondScopes) => {
            const { stub, owner, auth } = setup();
            stub.responder = (method) => (method === "authentication.getSession" ? SESSION : null);
            await owner.runAs("e", () =>
                Promise.all([auth.getSession("p", firstScopes, first), auth.getSession("p", secondScopes, second)]),
            );
            expect(stub.requests.filter((r) => r.method === "authentication.getSession")).toHaveLength(2);
        },
    );

    it("outside of an extension, or with a challenge, getSession rejects without asking the host", async () => {
        const { stub, owner, auth } = setup();
        await expect(auth.getSession("p", [])).rejects.toThrow(
            "authentication.getSession: called outside of an extension",
        );
        await expect(owner.runAs("e", () => auth.getSession("p", { wwwAuthenticate: "Bearer" }, {}))).rejects.toThrow(
            "The authentication provider 'p' does not support getting sessions from challenges.",
        );
        expect(stub.requests).toEqual([]);
    });

    it("getAccounts is one request to the host", async () => {
        const { stub, auth } = setup();
        stub.responder = (method) => (method === "authentication.getAccounts" ? [SESSION.account] : null);
        await expect(auth.getAccounts("p")).resolves.toEqual([SESSION.account]);
        expect(stub.requests).toStrictEqual([{ method: "authentication.getAccounts", params: { id: "p" } }]);
    });

    it("the host's sessionsChanged reaches every listener; malformed ones don't", () => {
        const { stub, auth } = setup();
        const listener = vi.fn();
        auth.onDidChangeSessions(listener);
        stub.fire("authentication.sessionsChanged", { id: "p", label: "P" });
        stub.fire("authentication.sessionsChanged", { id: "p" });
        expect(listener).toHaveBeenCalledExactlyOnceWith({ provider: { id: "p", label: "P" } });
    });

    it("a change for some extensions reaches only the listeners those extensions subscribed, in any id case", () => {
        const { stub, auth, owner } = setup();
        const mine = vi.fn();
        const other = vi.fn();
        const nobodys = vi.fn();
        const context = { name: "ctx" };
        owner.runAs("Pub.Mine", () => auth.onDidChangeSessions(mine, context));
        owner.runAs("pub.other", () => auth.onDidChangeSessions(other));
        auth.onDidChangeSessions(nobodys);
        stub.fire("authentication.sessionsChanged", { id: "p", label: "P", extensionIds: ["pub.mine"] });
        expect(mine).toHaveBeenCalledExactlyOnceWith({ provider: { id: "p", label: "P" } });
        expect(mine.mock.contexts[0]).toBe(context);
        expect(other).not.toHaveBeenCalled();
        expect(nobodys).not.toHaveBeenCalled();

        stub.fire("authentication.sessionsChanged", { id: "p", label: "P" });
        expect([mine, other, nobodys].map((listener) => listener.mock.calls.length)).toEqual([2, 1, 1]);

        const disposables: vscode.Disposable[] = [];
        const late = vi.fn();
        owner.runAs("pub.other", () => auth.onDidChangeSessions(late, undefined, disposables));
        disposables[0].dispose();
        stub.fire("authentication.sessionsChanged", { id: "p", label: "P" });
        expect(late).not.toHaveBeenCalled();
    });
});
