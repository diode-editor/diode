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
        changes.fire({ added: [], removed: [], changed: [] });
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
            { method: "authentication.didChangeSessions", params: { id: "p" } },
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
        await expect(stub.callRequest("authentication.removeSession", { id: "p", sessionId: "s" })).resolves.toBeNull();
        expect(provider.removeSession).toHaveBeenCalledWith("s");

        await expect(stub.callRequest("authentication.createSession", { id: "x", scopes: [] })).rejects.toThrow(
            "Unable to find authentication provider with handle: x",
        );
        await expect(stub.callRequest("authentication.getSessions", { id: "p" })).rejects.toThrow(
            "authentication.getSessions: malformed request",
        );
        await expect(stub.callRequest("authentication.createSession", {})).rejects.toThrow(
            "authentication.createSession: malformed request",
        );
        await expect(stub.callRequest("authentication.removeSession", { id: "p" })).rejects.toThrow(
            "authentication.removeSession: malformed request",
        );
    });

    it("getSession: ensureProvider first, then the request with the caller's id and the options on the wire", async () => {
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
        expect(stub.requests).toEqual([
            { method: "authentication.ensureProvider", params: { id: "p" } },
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
        expect(stub.requests.filter((r) => r.method === "authentication.getSession").map((r) => r.params)).toEqual([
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

    it("getAccounts ensures the provider first", async () => {
        const { stub, auth } = setup();
        stub.responder = (method) => (method === "authentication.getAccounts" ? [SESSION.account] : null);
        await expect(auth.getAccounts("p")).resolves.toEqual([SESSION.account]);
        expect(stub.requests.map((r) => r.method)).toEqual([
            "authentication.ensureProvider",
            "authentication.getAccounts",
        ]);
        expect(stub.requests[1].params).toEqual({ providerId: "p" });
    });

    it("the host's sessionsChanged reaches every listener; malformed ones don't", () => {
        const { stub, auth } = setup();
        const listener = vi.fn();
        auth.onDidChangeSessions(listener);
        stub.fire("authentication.sessionsChanged", { id: "p", label: "P" });
        stub.fire("authentication.sessionsChanged", { id: "p" });
        expect(listener).toHaveBeenCalledExactlyOnceWith({ provider: { id: "p", label: "P" } });
    });
});
