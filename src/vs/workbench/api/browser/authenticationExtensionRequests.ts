import { CancellationTokenNone } from "../../../base/common/cancellation.ts";
import { Disposable, dispose, type IDisposable } from "../../../base/common/lifecycle.ts";
import type { ILogger } from "../../../platform/log/common/iLogger.ts";
import type { AuthenticationSession } from "../../services/authentication/common/authentication.ts";
import type { AuthenticationAccessService } from "../../services/authentication/common/authenticationAccessService.ts";
import type { AuthenticationRequestsService } from "../../services/authentication/common/authenticationRequestsService.ts";
import type { AuthenticationService } from "../../services/authentication/common/authenticationService.ts";

import type { IAuthenticationUi } from "./mainThreadAuthentication.ts";

const SCOPES_SEPARATOR = " ";

/** Upstream `scopesMatch` (`base/common/oauth.ts`): the same scopes in any order. */
function scopesMatch(a: readonly string[], b: readonly string[]): boolean {
    if (a.length !== b.length) return false;
    const sortedB = [...b].sort();
    return [...a].sort().every((scope, index) => scope === sortedB[index]);
}

interface ISignInRequest {
    readonly extensionIds: string[];
    readonly disposables: IDisposable[];
}

interface IAccessRequest {
    readonly possibleSessions: AuthenticationSession[];
    readonly disposable: IDisposable;
}

export interface IAuthenticationExtensionRequestsOptions {
    readonly service: AuthenticationService;
    readonly access: AuthenticationAccessService;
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
    /** provider id → scopes joined by a space → the request. */
    private readonly signIn = new Map<string, Map<string, ISignInRequest>>();
    /** provider id → extension id → the request. */
    private readonly accessRequests = new Map<string, Map<string, IAccessRequest>>();

    public constructor(private readonly options: IAuthenticationExtensionRequestsOptions) {
        super();
        const { service } = options;
        this.register(
            service.onDidChangeSessions(({ providerId, event }) => {
                if (event === undefined) return;
                this.updateNewSessionRequests(providerId, event.added);
                this.updateAccessRequests(providerId, event.removed);
            }),
        );
        // Upstream drops only the access requests: its providers outlive the extension host. Here the provider's
        // subprocess died, and the extensions ask again once they activate.
        this.register(
            service.onDidUnregisterAuthenticationProvider((providerId) => {
                for (const request of this.signIn.get(providerId)?.values() ?? []) dispose(request.disposables);
                this.signIn.delete(providerId);
                for (const extensionId of [...(this.accessRequests.get(providerId)?.keys() ?? [])]) {
                    this.removeAccessRequest(providerId, extensionId);
                }
            }),
        );
        this.register({
            dispose: () => {
                for (const requests of this.signIn.values()) {
                    for (const request of requests.values()) dispose(request.disposables);
                }
                for (const requests of this.accessRequests.values()) {
                    for (const request of requests.values()) request.disposable.dispose();
                }
            },
        });
    }

    /** Upstream `updateNewSessionRequests`: a session with the requested scopes settles the sign-in request. */
    public updateNewSessionRequests(providerId: string, added: readonly AuthenticationSession[]): void {
        const requests = this.signIn.get(providerId);
        if (requests === undefined) return;
        for (const [key, request] of [...requests]) {
            const scopes = key === "" ? [] : key.split(SCOPES_SEPARATOR);
            if (!added.some((session) => scopesMatch(session.scopes, scopes))) continue;
            dispose(request.disposables);
            requests.delete(key);
        }
        if (requests.size === 0) this.signIn.delete(providerId);
    }

    /** Upstream `requestNewSession`; the provider is registered: `getSession` has just asked it. */
    public requestNewSession(
        providerId: string,
        scopes: readonly string[],
        extensionId: string,
        extensionName: string,
    ): void {
        const { service, access, requests } = this.options;
        const provider = service.getProvider(providerId);
        const providerRequests = this.signIn.get(providerId) ?? new Map<string, ISignInRequest>();
        const key = scopes.join(SCOPES_SEPARATOR);
        const request = providerRequests.get(key) ?? { extensionIds: [], disposables: [] };
        if (request.extensionIds.includes(extensionId)) return;

        request.extensionIds.push(extensionId);
        request.disposables.push(
            requests.add({
                group: "2_signInRequests",
                label: `Sign in with ${provider.label} to use ${extensionName} (1)`,
                run: () =>
                    this.settle(async () => {
                        // The provider's `added` event settles the request (`updateNewSessionRequests`).
                        const session = await service.createSession(providerId, scopes);
                        access.updateAllowedExtensions(providerId, session.account.label, [
                            { id: extensionId, name: extensionName, allowed: true },
                        ]);
                        access.updateAccountPreference(extensionId, providerId, session.account.label);
                    }),
            }),
        );
        providerRequests.set(key, request);
        this.signIn.set(providerId, providerRequests);
    }

    /** Upstream `requestSessionAccess`: one request per extension and provider. */
    public requestSessionAccess(
        providerId: string,
        scopes: readonly string[],
        extensionId: string,
        extensionName: string,
        possibleSessions: readonly AuthenticationSession[],
    ): void {
        const providerRequests = this.accessRequests.get(providerId) ?? new Map<string, IAccessRequest>();
        if (providerRequests.has(extensionId)) return;
        const provider = this.options.service.getProvider(providerId);
        const disposable = this.options.requests.add({
            group: "3_accessRequests",
            label: `Grant access to ${provider.label} for ${extensionName}... (1)`,
            run: () =>
                this.settle(() => this.completeSessionAccessRequest(providerId, scopes, extensionId, extensionName)),
        });
        providerRequests.set(extensionId, { possibleSessions: [...possibleSessions], disposable });
        this.accessRequests.set(providerId, providerRequests);
    }

    /** Upstream `updateAccessRequests`; upstream's `if (indexOfSession)` misses the first session, this doesn't. */
    private updateAccessRequests(providerId: string, removed: readonly AuthenticationSession[]): void {
        for (const [extensionId, request] of [...(this.accessRequests.get(providerId) ?? [])]) {
            for (const session of removed) {
                const index = request.possibleSessions.findIndex((possible) => possible.id === session.id);
                if (index !== -1) request.possibleSessions.splice(index, 1);
            }
            if (request.possibleSessions.length === 0) this.removeAccessRequest(providerId, extensionId);
        }
    }

    private removeAccessRequest(providerId: string, extensionId: string): void {
        const requests = this.accessRequests.get(providerId);
        requests?.get(extensionId)?.disposable.dispose();
        requests?.delete(extensionId);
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
        const { service, access, ui } = this.options;
        const provider = service.getProvider(providerId);
        if (provider.supportsMultipleAccounts) {
            const session = await this.options.selectSession(
                providerId,
                extensionId,
                extensionName,
                scopes,
                request.possibleSessions,
            );
            access.updateAllowedExtensions(providerId, session.account.label, [
                { id: extensionId, name: extensionName, allowed: true },
            ]);
            access.updateAccountPreference(extensionId, providerId, session.account.label);
            this.removeAccessRequest(providerId, extensionId);
            return;
        }
        const accountName = request.possibleSessions[0].account.label;
        const choice = await ui.prompt(
            {
                severity: "info",
                message: `The extension '${extensionName}' wants to access the ${provider.label} account '${accountName}'.`,
                buttons: ["Allow", "Deny", "Cancel"],
            },
            CancellationTokenNone,
        );
        if (choice !== 0 && choice !== 1) return;
        access.updateAllowedExtensions(providerId, accountName, [
            { id: extensionId, name: extensionName, allowed: choice === 0 },
        ]);
        this.removeAccessRequest(providerId, extensionId);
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
