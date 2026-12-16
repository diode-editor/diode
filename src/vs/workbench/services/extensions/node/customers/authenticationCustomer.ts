import { DisposableMap, DisposableStore, type IDisposable } from "../../../../../base/common/lifecycle.ts";
import {
    type IWireAuthenticationSession,
    parseWireAuthenticationGetSession,
    parseWireAuthenticationProviderId,
    parseWireAuthenticationProviderRegistration,
    parseWireAuthenticationSession,
    parseWireAuthenticationSessions,
} from "../../../../api/common/authenticationWireTypes.ts";
import type { HostRpc } from "../../../../api/common/extHostProtocol.ts";
import type {
    IExtensionAuthenticationProviderProxy,
    IExtensionAuthenticationSink,
} from "../../../../api/common/iExtensionAuthenticationSink.ts";
import type { IExtensionHostContext, IExtensionHostCustomer } from "../../common/extensionHostCustomer.ts";

function noProvider(providerId: string): Error {
    return new Error(`No authentication provider '${providerId}' is currently registered.`);
}

/** Without the workbench (unit hosts) nobody registers a provider: there is nobody to ask for consent. */
export const NULL_EXTENSION_AUTHENTICATION_SINK: IExtensionAuthenticationSink = {
    registerProvider: () => ({ dispose: () => undefined }),
    didChangeSessions: () => undefined,
    onDidChangeSessions: () => ({ dispose: () => undefined }),
    ensureProvider: (providerId) => Promise.reject(noProvider(providerId)),
    getSession: (request) => Promise.reject(noProvider(request.providerId)),
    getAccounts: (providerId) => Promise.reject(noProvider(providerId)),
};

/**
 * Upstream `MainThreadAuthentication`'s RPC half. A provider lives as long as the subprocess that registered it:
 * the spawn's death unregisters them all, and the host's pending `getSession` gets a cancelled token.
 */
export class AuthenticationCustomer implements IExtensionHostCustomer {
    public constructor(private readonly sink: IExtensionAuthenticationSink = NULL_EXTENSION_AUTHENTICATION_SINK) {}

    public attach({ rpc }: IExtensionHostContext): IDisposable {
        const store = new DisposableStore();
        const providers = store.add(new DisposableMap<string>());
        const sink = this.sink;
        store.add(
            rpc.handleNotification("authentication.registerProvider", (params) => {
                const registration = parseWireAuthenticationProviderRegistration(params);
                if (registration === null) return;
                providers.set(
                    registration.id,
                    sink.registerProvider(registration, providerProxy(rpc, registration.id)),
                );
            }),
        );
        store.add(
            rpc.handleNotification("authentication.unregisterProvider", (params) => {
                const id = parseWireAuthenticationProviderId(params);
                if (id !== null) providers.deleteAndDispose(id);
            }),
        );
        store.add(
            rpc.handleNotification("authentication.didChangeSessions", (params) => {
                const id = parseWireAuthenticationProviderId(params);
                if (id !== null) sink.didChangeSessions(id);
            }),
        );
        store.add(
            sink.onDidChangeSessions((change) => {
                rpc.notify("authentication.sessionsChanged", change);
            }),
        );
        store.add(
            rpc.handleRequest("authentication.ensureProvider", async (params, token): Promise<null> => {
                const id = parseWireAuthenticationProviderId(params);
                if (id === null)
                    throw new Error("authentication.ensureProvider: expected { id } of a non-empty string");
                await sink.ensureProvider(id, token);
                return null;
            }),
        );
        store.add(
            rpc.handleRequest("authentication.getSession", async (params, token) => {
                const request = parseWireAuthenticationGetSession(params);
                if (request === null) throw new Error("authentication.getSession: malformed request");
                return (await sink.getSession(request, token)) ?? null;
            }),
        );
        store.add(
            rpc.handleRequest("authentication.getAccounts", async (params, token) => {
                const id = parseWireAuthenticationProviderId({
                    id: (params as { providerId?: unknown } | null)?.providerId,
                });
                if (id === null)
                    throw new Error("authentication.getAccounts: expected { providerId } of a non-empty string");
                return [...(await sink.getAccounts(id, token))];
            }),
        );
        return store;
    }
}

function providerProxy(rpc: HostRpc, id: string): IExtensionAuthenticationProviderProxy {
    return {
        getSessions: async (scopes, account, token) =>
            parseWireAuthenticationSessions(
                await rpc.request(
                    "authentication.getSessions",
                    { id, scopes: scopes ?? null, ...(account !== undefined ? { account } : {}) },
                    { token },
                ),
            ),
        createSession: async (scopes, account, token): Promise<IWireAuthenticationSession> => {
            const session = parseWireAuthenticationSession(
                await rpc.request(
                    "authentication.createSession",
                    { id, scopes, ...(account !== undefined ? { account } : {}) },
                    { token },
                ),
            );
            if (session === null) throw new Error(`The authentication provider '${id}' returned an invalid session.`);
            return session;
        },
        removeSession: async (sessionId) => {
            await rpc.request("authentication.removeSession", { id, sessionId });
        },
    };
}
