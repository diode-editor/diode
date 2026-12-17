import { distinct } from "../../../../base/common/arrays.ts";
import { raceTimeout } from "../../../../base/common/async.ts";
import { CancellationTokenNone, type ICancellationToken } from "../../../../base/common/cancellation.ts";
import { CancellationError } from "../../../../base/common/errorSerialization.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { Disposable, type IDisposable, toDisposable } from "../../../../base/common/lifecycle.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";
import { ON_AUTHENTICATION_REQUEST_PREFIX } from "../../extensions/common/activationEvents.ts";
import { ActivationKind, type IExtensionService } from "../../extensions/common/extensions.ts";

import {
    type AuthenticationSession,
    type AuthenticationSessionAccount,
    type IAuthenticationProvider,
    type IAuthenticationProviderInformation,
    parseAuthenticationContributions,
} from "./authentication.ts";

export const AuthenticationServiceDIToken = token<AuthenticationService>("AuthenticationService");

/** Upstream `tryActivateProvider`: how long to wait for the registration after the activation has finished. */
export const PROVIDER_REGISTRATION_TIMEOUT_MS = 5000;

/** Upstream `AuthenticationSessionsChangeEvent`, without `changed`: nothing on the host reads it. */
export interface IAuthenticationSessionsChangeEvent {
    readonly added: readonly AuthenticationSession[];
    readonly removed: readonly AuthenticationSession[];
}

export interface IAuthenticationSessionsChange {
    readonly providerId: string;
    readonly label: string;
    /** The provider's own event; empty when only an extension's access changed (as upstream). */
    readonly event: IAuthenticationSessionsChangeEvent;
}

/** Rejects once the token is cancelled; never resolves. */
function whenCancelled(cancellation: ICancellationToken, store: IDisposable[]): Promise<never> {
    return new Promise((_resolve, reject) => {
        store.push(
            cancellation.onCancellationRequested(() => {
                reject(new CancellationError());
            }),
        );
    });
}

/**
 * Upstream `AuthenticationService`: the registry of the providers the extensions registered and of those their
 * manifests declare, plus the activation of a missing one (`onAuthenticationRequest:<id>`).
 */
export class AuthenticationService extends Disposable {
    public static dependencies = [] as const;

    private readonly providers = new Map<string, IAuthenticationProvider>();
    private declared: readonly IAuthenticationProviderInformation[] = [];
    // Stryker disable next-line ArrowFunction: equivalent — awaiting `undefined` is the same as awaiting a resolved promise
    private activate: (event: string) => Promise<void> = () => Promise.resolve();

    private readonly onDidRegisterEmitter = this.register(new Emitter<string>());
    private readonly onDidUnregisterEmitter = this.register(new Emitter<string>());
    private readonly onDidChangeSessionsEmitter = this.register(new Emitter<IAuthenticationSessionsChange>());

    /** A provider's sessions changed, or an extension's access to an account did (upstream fires both). */
    public readonly onDidChangeSessions = this.onDidChangeSessionsEmitter.event;

    /** The id of a provider that went away (its extension stopped or its subprocess died). */
    public readonly onDidUnregisterAuthenticationProvider = this.onDidUnregisterEmitter.event;

    public get declaredProviders(): readonly IAuthenticationProviderInformation[] {
        return this.declared;
    }

    public setDeclaredProviders(providers: readonly IAuthenticationProviderInformation[]): void {
        this.declared = providers;
    }

    /** The extension service, so the provider's extension starts on the first request. */
    public setActivator(activate: (event: string) => Promise<void>): void {
        this.activate = activate;
    }

    /** Only the registered providers, as upstream: a declared one that has not started has no accounts to show. */
    public getProviderIds(): readonly string[] {
        return [...this.providers.keys()];
    }

    public isAuthenticationProviderRegistered(id: string): boolean {
        return this.providers.has(id);
    }

    public registerAuthenticationProvider(provider: IAuthenticationProvider): IDisposable {
        this.providers.set(provider.id, provider);
        this.onDidRegisterEmitter.fire(provider.id);
        return toDisposable(() => {
            if (this.providers.get(provider.id) !== provider) return;
            this.providers.delete(provider.id);
            this.onDidUnregisterEmitter.fire(provider.id);
        });
    }

    public getProvider(id: string): IAuthenticationProvider {
        const provider = this.providers.get(id);
        if (provider === undefined) throw new Error(`No authentication provider '${id}' is currently registered.`);
        return provider;
    }

    public fireSessionsChanged(providerId: string, label: string, event: IAuthenticationSessionsChangeEvent): void {
        this.onDidChangeSessionsEmitter.fire({ providerId, label, event });
    }

    public async getSessions(
        id: string,
        scopes?: readonly string[],
        account?: AuthenticationSessionAccount,
        cancellation: ICancellationToken = CancellationTokenNone,
    ): Promise<readonly AuthenticationSession[]> {
        const provider = await this.ensureProvider(id, cancellation);
        return await provider.getSessions(scopes, account, cancellation);
    }

    public async createSession(
        id: string,
        scopes: readonly string[],
        account?: AuthenticationSessionAccount,
        cancellation: ICancellationToken = CancellationTokenNone,
    ): Promise<AuthenticationSession> {
        const provider = await this.ensureProvider(id, cancellation);
        return await provider.createSession(scopes, account, cancellation);
    }

    /** Upstream: only a registered provider; it reports the removal by its own `onDidChangeSessions`. */
    public async removeSession(id: string, sessionId: string): Promise<void> {
        await this.getProvider(id).removeSession(sessionId);
    }

    /** Unique by `label`, in the order of the sessions. */
    public async getAccounts(
        id: string,
        cancellation: ICancellationToken = CancellationTokenNone,
    ): Promise<readonly AuthenticationSessionAccount[]> {
        const sessions = await this.getSessions(id, undefined, undefined, cancellation);
        return distinct(
            sessions.map((session) => session.account),
            (account) => account.label,
        );
    }

    /** Upstream `tryActivateProvider`: the activation and the registration race, then a grace period. */
    public async ensureProvider(
        id: string,
        cancellation: ICancellationToken = CancellationTokenNone,
    ): Promise<IAuthenticationProvider> {
        const existing = this.providers.get(id);
        if (existing !== undefined) return existing;
        const subscriptions: IDisposable[] = [];
        try {
            const registered = new Promise<void>((resolve) => {
                subscriptions.push(
                    this.onDidRegisterEmitter.event((registeredId) => {
                        if (registeredId === id) resolve();
                    }),
                );
            });
            const cancelled = whenCancelled(cancellation, subscriptions);
            const activation = this.activate(`${ON_AUTHENTICATION_REQUEST_PREFIX}${id}`);
            await Promise.race([activation, registered, cancelled]);
            // Deviation from upstream: upstream ships a built-in `github` provider, Diode doesn't. A silent
            // `getSession("github")` (vscode-buf before its release download, under its own 5 s fetch
            // timeout) must not wait for a provider nobody declares: an undeclared one registers in
            // `activate()`, which has finished here.
            if (!this.providers.has(id) && !this.declared.some((provider) => provider.id === id)) {
                throw new Error(`No authentication provider '${id}' is currently registered.`);
            }
            // Settled at once when the activation already registered it.
            await Promise.race([raceTimeout(registered, PROVIDER_REGISTRATION_TIMEOUT_MS), cancelled]);
            const provider = this.providers.get(id);
            if (provider === undefined) {
                throw new Error(`Timed out waiting for authentication provider '${id}' to register.`);
            }
            return provider;
        } finally {
            for (const subscription of subscriptions) subscription.dispose();
        }
    }
}

/** `contributes.authentication` of the manifests (upstream's extension point handler) and the activator. */
export function bindExtensionAuthentication(
    authentication: AuthenticationService,
    extensions: IExtensionService,
    logger: ILogger,
): void {
    authentication.setDeclaredProviders(
        parseAuthenticationContributions(
            extensions.extensions.map((extension) => ({
                extensionId: extension.id,
                authentication: extension.manifest.contributes?.authentication,
            })),
            (extensionId, message) => {
                logger.warn(`${extensionId}: ${message}`);
            },
        ),
    );
    // Immediate, as upstream `doGetSession`: an extension asks for a session from its own `activate()`, which the
    // startup activations wait for (vscode-buf in `onLanguage:proto`).
    authentication.setActivator((event) => extensions.activateByEvent(event, ActivationKind.Immediate));
}
