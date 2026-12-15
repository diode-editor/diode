import type { ICancellationToken } from "../../../base/common/cancellation.ts";
import type { Event } from "../../../base/common/event.ts";
import type { IDisposable } from "../../../base/common/lifecycle.ts";

import type {
    IWireAuthenticationGetSession,
    IWireAuthenticationProviderRegistration,
    IWireAuthenticationSession,
    IWireAuthenticationSessionAccount,
    IWireAuthenticationSessionsChanged,
} from "./authenticationWireTypes.ts";

/** The subprocess's provider, as the host calls it (upstream `ExtHostAuthenticationShape.$getSessions` & co.). */
export interface IExtensionAuthenticationProviderProxy {
    getSessions(
        scopes: readonly string[] | undefined,
        account: IWireAuthenticationSessionAccount | undefined,
        token: ICancellationToken,
    ): Promise<readonly IWireAuthenticationSession[]>;
    createSession(
        scopes: readonly string[],
        account: IWireAuthenticationSessionAccount | undefined,
        token: ICancellationToken,
    ): Promise<IWireAuthenticationSession>;
    removeSession(sessionId: string): Promise<void>;
}

/** Upstream `MainThreadAuthenticationShape`; `token` is cancelled when the asking subprocess dies. */
export interface IExtensionAuthenticationSink {
    registerProvider(
        registration: IWireAuthenticationProviderRegistration,
        proxy: IExtensionAuthenticationProviderProxy,
    ): IDisposable;
    didChangeSessions(providerId: string): void;
    /** To every extension of the subprocess. */
    readonly onDidChangeSessions: Event<IWireAuthenticationSessionsChanged>;
    ensureProvider(providerId: string, token: ICancellationToken): Promise<void>;
    getSession(
        request: IWireAuthenticationGetSession,
        token: ICancellationToken,
    ): Promise<IWireAuthenticationSession | undefined>;
    getAccounts(providerId: string, token: ICancellationToken): Promise<readonly IWireAuthenticationSessionAccount[]>;
}
