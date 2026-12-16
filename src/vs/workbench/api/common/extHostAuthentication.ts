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
    return !Array.isArray(value) && typeof (value as { wwwAuthenticate?: unknown }).wwwAuthenticate === "string";
}

function interactiveKey(value: boolean | PresentationOptions | undefined): string {
    return typeof value === "boolean" ? `${value}` : `'${value?.detail}/${value?.learnMore?.toString()}'`;
}

/** Upstream's key: the extension, the provider, the sorted scopes and the options. */
function singlerKey(
    extensionId: string,
    providerId: string,
    scopes: readonly string[],
    options: vscode.AuthenticationGetSessionOptions,
): string {
    const optionsStr = (Object.keys(options) as (keyof vscode.AuthenticationGetSessionOptions)[])
        .map((key) => {
            switch (key) {
                case "account":
                    return `${key}:${options.account?.id}`;
                case "createIfNone":
                case "forceNewSession":
                    return `${key}:${interactiveKey(options[key])}`;
                default:
                    return `${key}:${!!options[key]}`;
            }
        })
        .sort()
        .join(", ");
    return `${extensionId} ${providerId} ${[...scopes].sort().join(" ")} ${optionsStr}`;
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

export function createAuthentication(rpc: SubprocessRpc, owner: ExtensionOwner): typeof vscode.authentication {
    const providers = new Map<string, IRegisteredProvider>();
    const singler = new TaskSingler<vscode.AuthenticationSession | undefined>();
    const onDidChangeSessions = new EventEmitter<vscode.AuthenticationSessionsChangeEvent>();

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
        onDidChangeSessions.fire({ provider: { id: change.id, label: change.label } });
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
        const key = singlerKey(extensionId.toLowerCase(), providerId, scopes, options);
        return singler.getOrCreate(key, async () => {
            await rpc.request("authentication.ensureProvider", { id: providerId });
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
        getAccounts: async (providerId: string): Promise<readonly vscode.AuthenticationSessionAccountInformation[]> => {
            await rpc.request("authentication.ensureProvider", { id: providerId });
            return await rpc.request("authentication.getAccounts", { id: providerId });
        },
        onDidChangeSessions: onDidChangeSessions.event,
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
            const listener = provider.onDidChangeSessions(() => {
                rpc.notify("authentication.didChangeSessions", { id });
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
