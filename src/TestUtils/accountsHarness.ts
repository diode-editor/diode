import { Size } from "@tuidom/core/common/geometryPromitives";
import { type Mock, vi } from "vitest";

import { CancellationTokenNone } from "../vs/base/common/cancellation.ts";
import type { IExtension } from "../vs/platform/extensions/common/iExtension.ts";
import { ILogServiceDIToken } from "../vs/platform/log/common/iLogServiceDIToken.ts";
import { NULL_STATE_SERVICE } from "../vs/platform/state/common/nullStateService.ts";
import { MainThreadAuthentication } from "../vs/workbench/api/browser/mainThreadAuthentication.ts";
import type { IWireAuthenticationGetSessionOptions } from "../vs/workbench/api/common/authenticationWireTypes.ts";
import type { AuthenticationSession } from "../vs/workbench/services/authentication/common/authentication.ts";
import { AuthenticationAccessServiceDIToken } from "../vs/workbench/services/authentication/common/authenticationAccessService.ts";
import { AuthenticationRequestsServiceDIToken } from "../vs/workbench/services/authentication/common/authenticationRequestsService.ts";
import { AuthenticationServiceDIToken } from "../vs/workbench/services/authentication/common/authenticationService.ts";
import { AuthenticationUsageServiceDIToken } from "../vs/workbench/services/authentication/common/authenticationUsageService.ts";
import {
    ExtensionServiceDIToken,
    type IExtensionService,
} from "../vs/workbench/services/extensions/common/extensions.ts";
import { installedExtensionDisplayName } from "../vs/workbench/services/extensions/common/extensionUrlHandler.ts";
import {
    type INotificationMessage,
    NotificationServiceDIToken,
} from "../vs/workbench/services/notification/browser/notificationService.ts";

import { createAppTestHarness, type IAppHarness } from "./AppTestHarness.ts";
import { FakeAuthenticationUi, type IScopedStateStore, scopedStateStore } from "./authentication.ts";
import { typeText } from "./domQueries.ts";

export function accountSession(label: string, scopes: readonly string[] = ["read"]): AuthenticationSession {
    return { id: `${label}-${scopes.join(",")}`, accessToken: `t-${label}`, account: { id: label, label }, scopes };
}

/** An installed extension with a display name, as the extension service lists it. */
export function installedExtension(id: string, displayName: string): IExtension {
    return {
        id,
        manifest: { name: id, displayName } as IExtension["manifest"],
        location: `/ext/${id}`,
        isBuiltin: false,
    };
}

export interface IMemoryProvider {
    readonly sessions: AuthenticationSession[];
    /** The account `createSession` signs in to next. */
    next: string;
    /** `removeSession` rejects with it. */
    failRemoval?: string;
    /** `createSession` rejects with it. */
    failSignIn?: string;
    /** `getSessions` rejects with it. */
    failListing?: string;
    readonly removeSession: Mock<(sessionId: string) => Promise<void>>;
}

export interface IAccountsHarness extends IAppHarness {
    readonly sink: MainThreadAuthentication;
    readonly ui: FakeAuthenticationUi;
    readonly notifications: INotificationMessage[];
    /** The stored access, preferences and uses (`application` and `workspace`). */
    readonly state: IScopedStateStore;
    /** Registers an in-memory provider through the extension sink, as an extension would. */
    registerProvider(
        id: string,
        label: string,
        options?: { readonly multi?: boolean; readonly sessions?: readonly AuthenticationSession[] },
    ): IMemoryProvider;
    /** A consumer extension's `getSession`. */
    getSession(
        extensionId: string,
        providerId: string,
        options?: IWireAuthenticationGetSessionOptions,
        scopes?: readonly string[],
    ): Promise<AuthenticationSession | undefined>;
    screen(): string;
    /** The first screen line containing `text`. */
    row(text: string): string | undefined;
    /** Runs a command and lets its first picker render; `done` settles with the command. */
    run(commandId: string, ...args: unknown[]): Promise<{ readonly done: Promise<unknown> }>;
    press(...keys: string[]): Promise<void>;
    type(text: string): Promise<void>;
}

/**
 * The app with the account services and the production extension sink over in-memory providers; the dialogs of the
 * sink are a {@link FakeAuthenticationUi}, the actions' own messages are recorded in {@link IAccountsHarness.notifications}.
 */
export async function createAccountsHarness(extensions: readonly IExtension[]): Promise<IAccountsHarness> {
    const extensionService = { extensions } as unknown as IExtensionService;
    const state = scopedStateStore();
    const h = createAppTestHarness({
        size: new Size(100, 30),
        stateService: { ...NULL_STATE_SERVICE, get: state.get, store: state.store, remove: state.remove },
        containerOverrides: (container) => {
            container.bind(ExtensionServiceDIToken, () => extensionService);
        },
    });
    await h.workbench.activate();
    const { container, testApp } = h;
    const service = container.get(AuthenticationServiceDIToken);
    const ui = new FakeAuthenticationUi();
    const sink = new MainThreadAuthentication({
        service,
        access: container.get(AuthenticationAccessServiceDIToken),
        usage: container.get(AuthenticationUsageServiceDIToken),
        requests: container.get(AuthenticationRequestsServiceDIToken),
        ui,
        extensionDisplayName: (id) => installedExtensionDisplayName(extensions, id),
        logger: container.get(ILogServiceDIToken).createLogger("extensions"),
    });
    const notifications: INotificationMessage[] = [];
    const notificationService = container.get(NotificationServiceDIToken);
    const show = notificationService.show.bind(notificationService);
    vi.spyOn(notificationService, "show").mockImplementation((message) => {
        notifications.push(message);
        return show(message);
    });

    const screen = (): string => {
        testApp.render();
        return testApp.backend.screenToString();
    };
    // A macrotask turn drains every microtask chain: the in-memory providers answer without timers.
    const settle = async (): Promise<void> => {
        await new Promise<void>((resolve) => {
            setImmediate(resolve);
        });
        testApp.render();
    };
    return {
        ...h,
        sink,
        ui,
        notifications,
        state,
        registerProvider(id, label, options = {}) {
            const sessions = [...(options.sessions ?? [])];
            const provider: IMemoryProvider = {
                sessions,
                next: "new",
                removeSession: vi.fn((sessionId: string) => {
                    if (provider.failRemoval !== undefined) return Promise.reject(new Error(provider.failRemoval));
                    const index = sessions.findIndex((session) => session.id === sessionId);
                    const [removed] = sessions.splice(index, 1);
                    sink.didChangeSessions({ id, added: [], removed: [removed] });
                    return Promise.resolve();
                }),
            };
            sink.registerProvider(
                { id, label, supportsMultipleAccounts: options.multi === true },
                {
                    getSessions: (scopes) =>
                        provider.failListing !== undefined
                            ? Promise.reject(new Error(provider.failListing))
                            : Promise.resolve(
                                  sessions.filter(
                                      (session) =>
                                          scopes === undefined || scopes.every((s) => session.scopes.includes(s)),
                                  ),
                              ),
                    createSession: (scopes) => {
                        if (provider.failSignIn !== undefined) return Promise.reject(new Error(provider.failSignIn));
                        const created = accountSession(provider.next, scopes);
                        sessions.push(created);
                        sink.didChangeSessions({ id, added: [created], removed: [] });
                        return Promise.resolve(created);
                    },
                    removeSession: provider.removeSession,
                },
            );
            return provider;
        },
        getSession: (extensionId, providerId, options = {}, scopes = ["read"]) =>
            sink.getSession({ providerId, scopes: [...scopes], extensionId, options }, CancellationTokenNone),
        screen,
        row: (text) =>
            screen()
                .split("\n")
                .find((line) => line.includes(text)),
        async run(commandId, ...args) {
            const done = Promise.resolve(h.commands.execute(commandId, ...args));
            // The pickers are shown after the asynchronous account listing.
            await settle();
            return { done };
        },
        async press(...keys) {
            for (const key of keys) {
                testApp.sendKey(key);
                await settle();
            }
            await settle();
        },
        async type(text) {
            typeText(testApp, text);
            await settle();
        },
    };
}
