import type * as vscode from "vscode";

import type {
    IWireAuthenticationGetSessionOptions,
    IWireAuthenticationInteractiveOptions,
    IWireAuthenticationSession,
} from "./authenticationWireTypes.ts";
import {
    parseWireAuthenticationCreateSession,
    parseWireAuthenticationGetSessions,
    parseWireAuthenticationRemoveSession,
    parseWireAuthenticationSessionsChanged,
} from "./authenticationWireTypes.ts";
import type { SubprocessRpc } from "./extHostProtocol.ts";
import type { ExtensionOwner } from "./vscodeHostContext.ts";
import { DisposableImpl, EventEmitter } from "./vscodeTypes.ts";

/**
 * Upstream `ExtHostAuthentication` without dynamic (MCP) providers and challenges: the providers live here, the
 * consent prompt, the account pick and the stored access live on the host (`MainThreadAuthentication`).
 */

const OUTPUT_CHANNEL = "extensions";
const OUTPUT_LABEL = "Extensions";

/** Plus `learnMore` of the proposed `authLearnMore` API, which upstream's main thread honors. */
type PresentationOptions = vscode.AuthenticationGetSessionPresentationOptions & { readonly learnMore?: vscode.Uri };

interface IRegisteredProvider {
    readonly provider: vscode.AuthenticationProvider;
    readonly listener: vscode.Disposable;
}

/** Upstream `TaskSingler`: equal concurrent requests share one promise. */
class TaskSingler<T> {
    private readonly inFlight = new Map<string, Promise<T>>();

    public getOrCreate(key: string, task: () => Promise<T>): Promise<T> {
        const existing = this.inFlight.get(key);
        if (existing !== undefined) return existing;
        const promise = task().finally(() => {
            this.inFlight.delete(key);
        });
        this.inFlight.set(key, promise);
        return promise;
    }
}

function isChallengeRequest(value: unknown): value is vscode.AuthenticationWwwAuthenticateRequest {
    return typeof (value as { wwwAuthenticate?: unknown }).wwwAuthenticate === "string";
}

function toWireInteractive(
    value: boolean | PresentationOptions | undefined,
): boolean | IWireAuthenticationInteractiveOptions | undefined {
    if (value === undefined || typeof value === "boolean") return value;
    return {
        ...(value.detail !== undefined ? { detail: value.detail } : {}),
        ...(value.learnMore !== undefined ? { learnMore: value.learnMore.toString() } : {}),
    };
}

function toWireOptions(options: vscode.AuthenticationGetSessionOptions): IWireAuthenticationGetSessionOptions {
    const createIfNone = toWireInteractive(options.createIfNone);
    const forceNewSession = toWireInteractive(options.forceNewSession);
    return {
        ...(createIfNone !== undefined ? { createIfNone } : {}),
        ...(forceNewSession !== undefined ? { forceNewSession } : {}),
        ...(options.silent !== undefined ? { silent: options.silent } : {}),
        ...(options.clearSessionPreference !== undefined
            ? { clearSessionPreference: options.clearSessionPreference }
            : {}),
        ...(options.account !== undefined ? { account: { id: options.account.id, label: options.account.label } } : {}),
    };
}

/**
 * Upstream's key: the extension, the provider, the sorted scopes and the options; an account counts by its id, as
 * upstream's.
 */
function singlerKey(
    extensionId: string,
    providerId: string,
    scopes: readonly string[],
    options: vscode.AuthenticationGetSessionOptions,
): string {
    const wire = { ...toWireOptions(options), account: options.account?.id };
    // Stryker disable next-line MethodExpression: equivalent — any case folding makes `Pub.Ext` and `pub.ext` one key
    return JSON.stringify([extensionId.toLowerCase(), providerId, [...scopes].sort(), wire]);
}

export function createAuthentication(rpc: SubprocessRpc, owner: ExtensionOwner): typeof vscode.authentication {
    const providers = new Map<string, IRegisteredProvider>();
    const singler = new TaskSingler<vscode.AuthenticationSession | undefined>();
    const onDidChangeSessions = new EventEmitter<{
        readonly event: vscode.AuthenticationSessionsChangeEvent;
        readonly extensionIds?: readonly string[];
    }>();

    function requireProvider(id: string): vscode.AuthenticationProvider {
        const registered = providers.get(id);
        if (registered === undefined) throw new Error(`Unable to find authentication provider with handle: ${id}`);
        return registered.provider;
    }

    rpc.handleRequest("authentication.getSessions", async (params): Promise<IWireAuthenticationSession[]> => {
        const request = parseWireAuthenticationGetSessions(params);
        if (request === null) throw new Error("authentication.getSessions: malformed request");
        const provider = requireProvider(request.id);
        const sessions = await provider.getSessions(request.scopes ?? undefined, { account: request.account });
        return [...sessions];
    });
    rpc.handleRequest("authentication.createSession", async (params): Promise<IWireAuthenticationSession> => {
        const request = parseWireAuthenticationCreateSession(params);
        if (request === null) throw new Error("authentication.createSession: malformed request");
        const provider = requireProvider(request.id);
        return await provider.createSession(request.scopes, { account: request.account });
    });
    rpc.handleRequest("authentication.removeSession", async (params): Promise<null> => {
        const request = parseWireAuthenticationRemoveSession(params);
        if (request === null) throw new Error("authentication.removeSession: malformed request");
        await requireProvider(request.id).removeSession(request.sessionId);
        return null;
    });
    rpc.handleNotification("authentication.sessionsChanged", (params) => {
        const change = parseWireAuthenticationSessionsChanged(params);
        if (change === null) return;
        onDidChangeSessions.fire({
            event: { provider: { id: change.id, label: change.label } },
            extensionIds: change.extensionIds,
        });
    });

    function getSession(
        providerId: string,
        scopesOrRequest: readonly string[] | vscode.AuthenticationWwwAuthenticateRequest,
        options: vscode.AuthenticationGetSessionOptions = {},
    ): Promise<vscode.AuthenticationSession | undefined> {
        // Synchronously: the owner is not visible after the first `await`.
        const extensionId = owner.current;
        if (extensionId === undefined) {
            return Promise.reject(new Error("authentication.getSession: called outside of an extension"));
        }
        if (isChallengeRequest(scopesOrRequest)) {
            return Promise.reject(
                new Error(
                    `The authentication provider '${providerId}' does not support getting sessions from challenges.`,
                ),
            );
        }
        const scopes = [...scopesOrRequest];
        const key = singlerKey(extensionId, providerId, scopes, options);
        // The host activates a missing provider (`onAuthenticationRequest:<id>`) before asking it, as upstream's
        // `$ensureProvider` does: one round trip instead of two.
        return singler.getOrCreate(key, async () => {
            const session = await rpc.request("authentication.getSession", {
                providerId,
                scopes,
                extensionId,
                options: toWireOptions(options),
            });
            return session ?? undefined;
        });
    }

    return {
        // One implementation behind the overloads, as upstream's.
        getSession: getSession as typeof vscode.authentication.getSession,
        getAccounts: async (providerId: string): Promise<readonly vscode.AuthenticationSessionAccountInformation[]> =>
            await rpc.request("authentication.getAccounts", { id: providerId }),
        // Upstream filters per extension API object; the namespace here is shared, so by the subscriber.
        onDidChangeSessions: (listener, thisArgs, disposables) => {
            const subscriber = owner.current?.toLowerCase();
            return onDidChangeSessions.event(
                ({ event, extensionIds }) => {
                    // Widened so a subscriber outside any extension (no owner) matches no id.
                    const targets: readonly (string | undefined)[] | undefined = extensionIds;
                    if (targets === undefined || targets.includes(subscriber)) {
                        listener.call(thisArgs, event);
                    }
                },
                undefined,
                disposables,
            );
        },
        registerAuthenticationProvider: (
            id: string,
            label: string,
            provider: vscode.AuthenticationProvider,
            options?: vscode.AuthenticationProviderOptions,
        ): vscode.Disposable => {
            if (providers.has(id)) {
                rpc.notify("output.append", {
                    channel: OUTPUT_CHANNEL,
                    label: OUTPUT_LABEL,
                    level: "error",
                    value: `An authentication provider with id '${id}' is already registered. The existing provider will not be replaced.`,
                });
                return new DisposableImpl(() => undefined);
            }
            // Upstream `$sendDidChangeSessions(id, e)`: the host settles the sign-in and access requests by it.
            const listener = provider.onDidChangeSessions((e) => {
                rpc.notify("authentication.didChangeSessions", {
                    id,
                    added: [...(e.added ?? [])],
                    removed: [...(e.removed ?? [])],
                });
            });
            const registered: IRegisteredProvider = { provider, listener };
            providers.set(id, registered);
            rpc.notify("authentication.registerProvider", {
                id,
                label,
                supportsMultipleAccounts: options?.supportsMultipleAccounts ?? false,
            });
            // Unlike upstream, only the winning registration unregisters: the loser's dispose must not drop the winner.
            return new DisposableImpl(() => {
                if (providers.get(id) !== registered) return;
                providers.delete(id);
                listener.dispose();
                rpc.notify("authentication.unregisterProvider", { id });
            });
        },
    };
}
