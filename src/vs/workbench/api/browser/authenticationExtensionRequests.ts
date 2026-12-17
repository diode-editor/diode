import { equals } from "../../../base/common/arrays.ts";
import { CancellationTokenNone } from "../../../base/common/cancellation.ts";
import { Disposable, DisposableMap, type IDisposable } from "../../../base/common/lifecycle.ts";
import type { ILogger } from "../../../platform/log/common/iLogger.ts";
import type { AuthenticationSession } from "../../services/authentication/common/authentication.ts";
import type { AuthenticationAccessService } from "../../services/authentication/common/authenticationAccessService.ts";
import type { AuthenticationRequestsService } from "../../services/authentication/common/authenticationRequestsService.ts";
import type { AuthenticationService } from "../../services/authentication/common/authenticationService.ts";
import type { AuthenticationUsageService } from "../../services/authentication/common/authenticationUsageService.ts";

import type { IAuthenticationUi } from "./mainThreadAuthentication.ts";

/** Upstream `scopesMatch` (`base/common/oauth.ts`): the same scopes in any order. */
function scopesMatch(a: readonly string[], b: readonly string[]): boolean {
    return equals([...a].sort(), [...b].sort());
}

/** One key of upstream's `_signInRequestItems`: the menu item of every extension waiting for these scopes. */
class SignInRequest extends DisposableMap<string> {
    public constructor(public readonly scopes: readonly string[]) {
        super();
    }
}

interface IAccessRequest extends IDisposable {
    possibleSessions: readonly AuthenticationSession[];
}

export interface IAuthenticationExtensionRequestsOptions {
    readonly service: AuthenticationService;
    readonly access: AuthenticationAccessService;
    readonly usage: AuthenticationUsageService;
    readonly requests: AuthenticationRequestsService;
    readonly ui: IAuthenticationUi;
    readonly logger: ILogger;
    /** `MainThreadAuthentication`'s account pick; rejects on Escape. */
    readonly selectSession: (
        providerId: string,
        extensionId: string,
        extensionName: string,
        scopes: readonly string[],
        sessions: readonly AuthenticationSession[],
    ) => Promise<AuthenticationSession>;
}

/**
 * The request half of upstream `AuthenticationExtensionsService`: a passive `getSession` leaves a sign-in request
 * ("Sign in with … to use … (1)") or an access request ("Grant access to … for …... (1)") in
 * {@link AuthenticationRequestsService}; new sessions, removed sessions and a provider going away settle them.
 */
export class AuthenticationExtensionRequests extends Disposable {
    /** provider id → scopes joined by a space (upstream's key) → the request. */
    private readonly signIn = this.register(new DisposableMap<string, DisposableMap<string, SignInRequest>>());
    /** provider id → extension id → the request. */
    private readonly accessRequests = this.register(new DisposableMap<string, DisposableMap<string, IAccessRequest>>());

    public constructor(private readonly options: IAuthenticationExtensionRequestsOptions) {
        super();
        const { service } = options;
        this.register(
            service.onDidChangeSessions(({ providerId, event }) => {
                this.updateNewSessionRequests(providerId, event.added);
                this.updateAccessRequests(providerId, event.removed);
            }),
        );
        // Upstream drops only the access requests: its providers outlive the extension host. Here the provider's
        // subprocess died, and the extensions ask again once they activate.
        this.register(
            service.onDidUnregisterAuthenticationProvider((providerId) => {
                this.signIn.deleteAndDispose(providerId);
                this.accessRequests.deleteAndDispose(providerId);
            }),
        );
    }

    /** Upstream `updateNewSessionRequests`: a session with the requested scopes settles the sign-in request. */
    public updateNewSessionRequests(providerId: string, added: readonly AuthenticationSession[]): void {
        const requests = this.signIn.get(providerId);
        if (requests === undefined) return;
        for (const [key, request] of [...requests]) {
            if (added.some((session) => scopesMatch(session.scopes, request.scopes))) requests.deleteAndDispose(key);
        }
    }

    /** Upstream `requestNewSession`; the provider is registered: `getSession` has just asked it. */
    public requestNewSession(
        providerId: string,
        scopes: readonly string[],
        extensionId: string,
        extensionName: string,
    ): void {
        const { service, requests } = this.options;
        const provider = service.getProvider(providerId);
        const providerRequests = this.signIn.get(providerId) ?? new DisposableMap<string, SignInRequest>();
        this.signIn.set(providerId, providerRequests, true);
        const key = scopes.join(" ");
        const request = providerRequests.get(key) ?? new SignInRequest(scopes);
        providerRequests.set(key, request, true);
        if (request.has(extensionId)) return;

        request.set(
            extensionId,
            requests.add({
                group: "2_signInRequests",
                label: `Sign in with ${provider.label} to use ${extensionName} (1)`,
                run: () =>
                    this.settle(async () => {
                        // The provider's `added` event settles the request (`updateNewSessionRequests`).
                        const session = await service.createSession(providerId, scopes);
                        this.grant(providerId, session.account.label, extensionId, extensionName, true);
                    }),
            }),
        );
    }

    /** Upstream `requestSessionAccess`: one request per extension and provider. */
    public requestSessionAccess(
        providerId: string,
        scopes: readonly string[],
        extensionId: string,
        extensionName: string,
        possibleSessions: readonly AuthenticationSession[],
    ): void {
        const providerRequests = this.accessRequests.get(providerId) ?? new DisposableMap<string, IAccessRequest>();
        this.accessRequests.set(providerId, providerRequests, true);
        if (providerRequests.has(extensionId)) return;
        const provider = this.options.service.getProvider(providerId);
        const item = this.options.requests.add({
            group: "3_accessRequests",
            label: `Grant access to ${provider.label} for ${extensionName}... (1)`,
            run: () =>
                this.settle(() => this.completeSessionAccessRequest(providerId, scopes, extensionId, extensionName)),
        });
        providerRequests.set(extensionId, {
            possibleSessions,
            dispose: () => {
                item.dispose();
            },
        });
    }

    /** Upstream `updateAccessRequests`; upstream's `if (indexOfSession)` misses the first session, this doesn't. */
    private updateAccessRequests(providerId: string, removed: readonly AuthenticationSession[]): void {
        const requests = this.accessRequests.get(providerId);
        if (requests === undefined) return;
        for (const [extensionId, request] of [...requests]) {
            request.possibleSessions = request.possibleSessions.filter(
                (possible) => !removed.some((session) => session.id === possible.id),
            );
            if (request.possibleSessions.length === 0) requests.deleteAndDispose(extensionId);
        }
    }

    /** Upstream `completeSessionAccessRequest` with `showGetSessionPrompt`. */
    private async completeSessionAccessRequest(
        providerId: string,
        scopes: readonly string[],
        extensionId: string,
        extensionName: string,
    ): Promise<void> {
        const request = this.accessRequests.get(providerId)?.get(extensionId);
        if (request === undefined) return;
        const { service, ui } = this.options;
        const provider = service.getProvider(providerId);
        if (provider.supportsMultipleAccounts) {
            const session = await this.options.selectSession(
                providerId,
                extensionId,
                extensionName,
                scopes,
                request.possibleSessions,
            );
            this.grant(providerId, session.account.label, extensionId, extensionName, true);
            this.options.usage.addAccountUsage(
                providerId,
                session.account.label,
                session.scopes,
                extensionId,
                extensionName,
            );
            this.deleteAccessRequest(providerId, extensionId);
            return;
        }
        const [session] = request.possibleSessions;
        const accountName = session.account.label;
        const choice = await ui.prompt(
            {
                severity: "info",
                message: `The extension '${extensionName}' wants to access the ${provider.label} account '${accountName}'.`,
                buttons: ["Allow", "Deny", "Cancel"],
            },
            CancellationTokenNone,
        );
        if (choice !== 0 && choice !== 1) return;
        // Upstream `showGetSessionPrompt` remembers the answer but not the account preference.
        this.grant(providerId, accountName, extensionId, extensionName, choice === 0, false);
        if (choice === 0)
            this.options.usage.addAccountUsage(providerId, accountName, session.scopes, extensionId, extensionName);
        this.deleteAccessRequest(providerId, extensionId);
    }

    /** The provider may have gone away while the extension's question was open. */
    private deleteAccessRequest(providerId: string, extensionId: string): void {
        this.accessRequests.get(providerId)?.deleteAndDispose(extensionId);
    }

    private grant(
        providerId: string,
        accountName: string,
        extensionId: string,
        extensionName: string,
        allowed: boolean,
        prefer = allowed,
    ): void {
        const { access } = this.options;
        access.updateAllowedExtensions(providerId, accountName, [{ id: extensionId, name: extensionName, allowed }]);
        if (prefer) access.updateAccountPreference(extensionId, providerId, accountName);
    }

    /** A cancelled or failed sign-in leaves the request in place, as upstream's menu action does. */
    private async settle(work: () => Promise<void>): Promise<void> {
        try {
            await work();
        } catch (error) {
            this.options.logger.warn(`Authentication request: ${String(error)}`);
        }
    }
}
