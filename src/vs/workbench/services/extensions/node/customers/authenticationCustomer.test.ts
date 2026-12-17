import { describe, expect, it, vi } from "vitest";

import { flushMicrotasks } from "../../../../../../TestUtils/timing.ts";
import {
    CancellationTokenNone,
    CancellationTokenSource,
    type ICancellationToken,
} from "../../../../../base/common/cancellation.ts";
import { Emitter } from "../../../../../base/common/event.ts";
import type { IWireAuthenticationSessionsChanged } from "../../../../api/common/authenticationWireTypes.ts";
import type {
    IExtensionAuthenticationProviderProxy,
    IExtensionAuthenticationSink,
} from "../../../../api/common/iExtensionAuthenticationSink.ts";
import { createInProcessChannelPair } from "../../../../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../../../../api/common/rpcEndpoint.ts";

import { AuthenticationCustomer, NULL_EXTENSION_AUTHENTICATION_SINK } from "./authenticationCustomer.ts";

const SESSION = { id: "s1", accessToken: "t", account: { id: "a", label: "alice" }, scopes: ["x"] };

function recordingSink() {
    const changes = new Emitter<IWireAuthenticationSessionsChanged>();
    const proxies = new Map<string, IExtensionAuthenticationProviderProxy>();
    const unregistered: string[] = [];
    const tokens: ICancellationToken[] = [];
    const sink = {
        registerProvider: vi.fn((registration: { id: string }, proxy: IExtensionAuthenticationProviderProxy) => {
            proxies.set(registration.id, proxy);
            return {
                dispose: () => {
                    unregistered.push(registration.id);
                },
            };
        }),
        didChangeSessions: vi.fn(),
        onDidChangeSessions: changes.event,
        getSession: vi.fn(
            (_request: unknown, token: ICancellationToken) =>
                new Promise<typeof SESSION | undefined>((resolve) => {
                    tokens.push(token);
                    resolve(undefined);
                }),
        ),
        getAccounts: vi.fn(() => Promise.resolve([SESSION.account])),
    } satisfies IExtensionAuthenticationSink;
    return { sink, changes, proxies, unregistered, tokens };
}

function setup(sink: IExtensionAuthenticationSink = recordingSink().sink) {
    const [a, b] = createInProcessChannelPair();
    const warnings: string[] = [];
    const host = new RpcEndpoint(a, {
        warn: (message: string) => warnings.push(message),
        trace: () => undefined,
    } as never);
    const peer = new RpcEndpoint(b);
    const spawn = new AuthenticationCustomer(sink).attach({ rpc: host as never, logger: undefined });
    return { host, peer, spawn, warnings };
}

describe("AuthenticationCustomer — vscode.authentication over the subprocess RPC", () => {
    it("registerProvider: the sink gets the registration and a proxy over the provider's requests", async () => {
        const rec = recordingSink();
        const { peer, warnings } = setup(rec.sink);
        const getSessions = vi.fn(() => [SESSION, { garbage: true }]);
        const createSession = vi.fn(() => SESSION);
        peer.handleRequest("authentication.getSessions", getSessions);
        peer.handleRequest("authentication.createSession", createSession);

        peer.notify("authentication.registerProvider", { id: "p", label: "P", supportsMultipleAccounts: true });
        peer.notify("authentication.registerProvider", { id: "", label: "bad" });
        await flushMicrotasks();
        expect(rec.sink.registerProvider).toHaveBeenCalledExactlyOnceWith(
            { id: "p", label: "P", supportsMultipleAccounts: true },
            expect.anything(),
        );

        const proxy = rec.proxies.get("p");
        await expect(proxy?.getSessions(undefined, undefined, CancellationTokenNone)).resolves.toEqual([SESSION]);
        expect(getSessions).toHaveBeenCalledWith({ id: "p", scopes: null }, expect.anything());
        await expect(proxy?.createSession(["x"], { id: "a", label: "alice" }, CancellationTokenNone)).resolves.toEqual(
            SESSION,
        );
        expect(createSession).toHaveBeenCalledWith(
            { id: "p", scopes: ["x"], account: { id: "a", label: "alice" } },
            expect.anything(),
        );
        expect(getSessions.mock.calls[0]).toStrictEqual([{ id: "p", scopes: null }, expect.anything()]);
        expect(warnings).toStrictEqual([]);
        await proxy?.getSessions(["y"], { id: "b", label: "bob" }, CancellationTokenNone);
        expect(getSessions).toHaveBeenLastCalledWith(
            { id: "p", scopes: ["y"], account: { id: "b", label: "bob" } },
            expect.anything(),
        );
    });

    it("the proxy's removeSession is a request that settles with the provider's", async () => {
        const rec = recordingSink();
        const { peer } = setup(rec.sink);
        const removeSession = vi.fn((params: unknown) => {
            if ((params as { sessionId: string }).sessionId === "bad") throw new Error("revoke failed");
            return null;
        });
        peer.handleRequest("authentication.removeSession", removeSession);
        peer.notify("authentication.registerProvider", { id: "p", label: "P" });
        await flushMicrotasks();
        const proxy = rec.proxies.get("p");
        await expect(proxy?.removeSession("s1")).resolves.toBeUndefined();
        expect(removeSession).toHaveBeenCalledExactlyOnceWith({ id: "p", sessionId: "s1" }, expect.anything());
        await expect(proxy?.removeSession("bad")).rejects.toThrow("revoke failed");
    });

    it("a provider answering createSession with garbage is an error, not a session", async () => {
        const rec = recordingSink();
        const { peer } = setup(rec.sink);
        peer.handleRequest("authentication.createSession", () => ({ id: 1 }) as never);
        peer.notify("authentication.registerProvider", { id: "p", label: "P", supportsMultipleAccounts: false });
        await flushMicrotasks();
        await expect(rec.proxies.get("p")?.createSession([], undefined, CancellationTokenNone)).rejects.toThrow(
            "The authentication provider 'p' returned an invalid session.",
        );
    });

    it("the provider's requests carry the host's cancellation; without an account none goes on the wire", async () => {
        const rec = recordingSink();
        const { peer } = setup(rec.sink);
        const seen: { params: unknown; token: ICancellationToken }[] = [];
        const pending = (params: unknown, token: ICancellationToken) => {
            seen.push({ params, token });
            return new Promise<never>(() => undefined);
        };
        peer.handleRequest("authentication.getSessions", pending as never);
        peer.handleRequest("authentication.createSession", pending as never);
        peer.notify("authentication.registerProvider", { id: "p", label: "P", supportsMultipleAccounts: false });
        await flushMicrotasks();
        const proxy = rec.proxies.get("p");
        const source = new CancellationTokenSource();
        void proxy?.getSessions(["x"], undefined, source.token).catch(() => undefined);
        void proxy?.createSession(["x"], undefined, source.token).catch(() => undefined);
        await flushMicrotasks();
        expect(seen.map((s) => s.params)).toStrictEqual([
            { id: "p", scopes: ["x"] },
            { id: "p", scopes: ["x"] },
        ]);
        source.cancel();
        await flushMicrotasks();
        expect(seen.map((s) => s.token.isCancellationRequested)).toEqual([true, true]);
    });

    it("unregisterProvider and the spawn's end dispose the registrations", async () => {
        const rec = recordingSink();
        const { peer, spawn } = setup(rec.sink);
        peer.notify("authentication.registerProvider", { id: "p", label: "P", supportsMultipleAccounts: false });
        peer.notify("authentication.registerProvider", { id: "q", label: "Q", supportsMultipleAccounts: false });
        peer.notify("authentication.unregisterProvider", { id: "p" });
        peer.notify("authentication.unregisterProvider", { id: 5 });
        await flushMicrotasks();
        expect(rec.unregistered).toEqual(["p"]);
        spawn.dispose();
        expect(rec.unregistered).toEqual(["p", "q"]);
    });

    it("didChangeSessions goes to the sink; the sink's change goes to the subprocess as sessionsChanged", async () => {
        const rec = recordingSink();
        const { peer } = setup(rec.sink);
        const received = vi.fn();
        peer.handleNotification("authentication.sessionsChanged", received);
        peer.notify("authentication.didChangeSessions", { id: "p" });
        peer.notify("authentication.didChangeSessions", {});
        await flushMicrotasks();
        expect(rec.sink.didChangeSessions).toHaveBeenCalledExactlyOnceWith({ id: "p", added: [], removed: [] });

        rec.changes.fire({ id: "p", label: "P" });
        rec.changes.fire({ id: "p", label: "P", extensionIds: ["a.b"] });
        await flushMicrotasks();
        expect(received.mock.calls.map(([params]: unknown[]) => params)).toEqual([
            { id: "p", label: "P" },
            { id: "p", label: "P", extensionIds: ["a.b"] },
        ]);
    });

    it("getSession and getAccounts are answered by the sink; malformed requests are rejected", async () => {
        const rec = recordingSink();
        const { peer } = setup(rec.sink);
        await expect(
            peer.request("authentication.getSession", {
                providerId: "p",
                scopes: ["x"],
                extensionId: "pub.ext",
                options: { createIfNone: { detail: "d" }, silent: false },
            }),
        ).resolves.toBeNull();
        expect(rec.sink.getSession).toHaveBeenCalledWith(
            { providerId: "p", scopes: ["x"], extensionId: "pub.ext", options: { createIfNone: { detail: "d" } } },
            expect.anything(),
        );
        await expect(peer.request("authentication.getAccounts", { id: "p" })).resolves.toEqual([SESSION.account]);

        await expect(peer.request("authentication.getSession", { providerId: "p" } as never)).rejects.toThrow(
            "authentication.getSession: malformed request",
        );
        await expect(peer.request("authentication.getAccounts", {} as never)).rejects.toThrow(
            "authentication.getAccounts: expected { id } of a non-empty string",
        );
    });

    it("a session from the sink is answered as is; the subprocess dying cancels the host's pending request", async () => {
        const rec = recordingSink();
        let release!: () => void;
        rec.sink.getSession.mockImplementation(
            (_request: unknown, token: ICancellationToken) =>
                new Promise((resolve) => {
                    rec.tokens.push(token);
                    release = () => {
                        resolve(SESSION);
                    };
                }),
        );
        const { peer, host } = setup(rec.sink);
        const answered = peer.request("authentication.getSession", {
            providerId: "p",
            scopes: [],
            extensionId: "e",
            options: {},
        });
        await flushMicrotasks();
        release();
        await expect(answered).resolves.toEqual(SESSION);

        void peer.request("authentication.getSession", { providerId: "p", scopes: [], extensionId: "e", options: {} });
        await flushMicrotasks();
        expect(rec.tokens[1].isCancellationRequested).toBe(false);
        host.dispose();
        expect(rec.tokens[1].isCancellationRequested).toBe(true);
    });

    it("without the workbench nobody signs in: requests reject with upstream's text", async () => {
        const { peer } = setup(NULL_EXTENSION_AUTHENTICATION_SINK);
        peer.notify("authentication.registerProvider", { id: "p", label: "P", supportsMultipleAccounts: false });
        peer.notify("authentication.didChangeSessions", { id: "p" });
        const message = "No authentication provider 'p' is currently registered.";
        await expect(
            peer.request("authentication.getSession", { providerId: "p", scopes: [], extensionId: "e", options: {} }),
        ).rejects.toThrow(message);
        await expect(peer.request("authentication.getAccounts", { id: "p" })).rejects.toThrow(message);
    });
});
