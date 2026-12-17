import { distinct } from "../../../base/common/arrays.ts";
import { CancellationTokenNone, type ICancellationToken } from "../../../base/common/cancellation.ts";
import { CancellationError } from "../../../base/common/errorSerialization.ts";
import { combinedDisposable, Disposable, type IDisposable } from "../../../base/common/lifecycle.ts";
import type { ILogger } from "../../../platform/log/common/iLogger.ts";
import type {
    AuthenticationSession,
    AuthenticationSessionAccount,
} from "../../services/authentication/common/authentication.ts";
import type { AuthenticationAccessService } from "../../services/authentication/common/authenticationAccessService.ts";
import type { AuthenticationRequestsService } from "../../services/authentication/common/authenticationRequestsService.ts";
import type { AuthenticationService } from "../../services/authentication/common/authenticationService.ts";
import type { AuthenticationUsageService } from "../../services/authentication/common/authenticationUsageService.ts";
import type {
    IWireAuthenticationGetSession,
    IWireAuthenticationGetSessionOptions,
    IWireAuthenticationInteractiveOptions,
    IWireAuthenticationProviderRegistration,
    IWireAuthenticationProviderSessionsChanged,
    IWireAuthenticationSessionsChanged,
} from "../common/authenticationWireTypes.ts";
import type {
    IExtensionAuthenticationProviderProxy,
    IExtensionAuthenticationSink,
} from "../common/iExtensionAuthenticationSink.ts";

import { AuthenticationExtensionRequests } from "./authenticationExtensionRequests.ts";

export interface IAuthenticationPrompt {
    readonly severity: "info" | "warn";
    readonly message: string;
    readonly detail?: string;
    /** The last one is the cancel button (Escape picks it). */
    readonly buttons: readonly string[];
}

export interface IAuthenticationPick {
    readonly title: string;
    readonly placeholder: string;
    readonly items: readonly string[];
}

/** The dialog, the quick pick and the opener; a cancelled token closes what is open and answers `undefined`. */
export interface IAuthenticationUi {
    /** The index of the pressed button; `undefined` — closed without one. */
    prompt(prompt: IAuthenticationPrompt, token: ICancellationToken): Promise<number | undefined>;
    /** The index of the picked item; `undefined` — Escape. */
    pick(pick: IAuthenticationPick, token: ICancellationToken): Promise<number | undefined>;
    openExternal(url: string): void;
}

export interface IMainThreadAuthenticationOptions {
    readonly service: AuthenticationService;
    readonly access: AuthenticationAccessService;
    /** Which extensions used an account: every session handed out (upstream `$getSession`). */
    readonly usage: AuthenticationUsageService;
    /** Where a passive `getSession` leaves its sign-in or access request (the status bar shows them). */
    readonly requests: AuthenticationRequestsService;
    readonly ui: IAuthenticationUi;
    /** The manifest's display name; the id when the extension is unknown. */
    readonly extensionDisplayName: (extensionId: string) => string | undefined;
    /** The `extensions` log, as upstream's `logService`. */
    readonly logger: ILogger;
}

const ALLOW_LABEL = "Allow";
const LEARN_MORE_LABEL = "Learn more";
const CANCEL_LABEL = "Cancel";
const SIGN_IN_TO_ANOTHER_ACCOUNT = "Sign in to another account";

function interactiveOptions(
    options: IWireAuthenticationGetSessionOptions,
): IWireAuthenticationInteractiveOptions | undefined {
    if (typeof options.forceNewSession === "object") return options.forceNewSession;
    // Stryker disable next-line ConditionalExpression: equivalent — `true` has no `detail` or `learnMore` either
    if (typeof options.createIfNone === "object") return options.createIfNone;
    return undefined;
}

function validateOptions(options: IWireAuthenticationGetSessionOptions): void {
    const conflicts: readonly [
        keyof IWireAuthenticationGetSessionOptions,
        keyof IWireAuthenticationGetSessionOptions,
    ][] = [
        ["forceNewSession", "createIfNone"],
        ["forceNewSession", "silent"],
        ["createIfNone", "silent"],
    ];
    for (const [first, second] of conflicts) {
        if (!!options[first] && !!options[second]) {
            throw new Error(`Invalid combination of options. Please remove one of the following: ${first}, ${second}`);
        }
    }
}

/**
 * Upstream `MainThreadAuthentication` (+ `AuthenticationExtensionsService.selectSession`): the consent prompt, the
 * account pick and the stored access over the providers of {@link AuthenticationService}.
 */
export class MainThreadAuthentication extends Disposable implements IExtensionAuthenticationSink {
    public readonly onDidChangeSessions;
    private readonly requests: AuthenticationExtensionRequests;

    public constructor(private readonly options: IMainThreadAuthenticationOptions) {
        super();
        const { service, access } = options;
        this.requests = this.register(
            new AuthenticationExtensionRequests({
                service,
                access,
                usage: options.usage,
                requests: options.requests,
                ui: options.ui,
                logger: options.logger,
                selectSession: (providerId, extensionId, extensionName, scopes, sessions) =>
                    this.selectSession(
                        providerId,
                        service.getProvider(providerId).label,
                        extensionId,
                        extensionName,
                        scopes,
                        sessions,
                        CancellationTokenNone,
                    ),
            }),
        );
        // Upstream `mainThreadAuthentication.ts:152`: a new account preference reaches only its extensions.
        this.onDidChangeSessions = (listener: (e: IWireAuthenticationSessionsChanged) => unknown): IDisposable =>
            combinedDisposable(
                service.onDidChangeSessions((e) => listener({ id: e.providerId, label: e.label })),
                access.onDidChangeAccountPreference(({ providerId, extensionIds }) => {
                    if (!service.isAuthenticationProviderRegistered(providerId)) return;
                    listener({ id: providerId, label: service.getProvider(providerId).label, extensionIds });
                }),
            );
        // Upstream `authenticationService.ts:121-133`: extensions wait for the event to learn they got access.
        this.register(
            access.onDidChangeExtensionSessionAccess((e) => {
                const label = service.isAuthenticationProviderRegistered(e.providerId)
                    ? service.getProvider(e.providerId).label
                    : e.accountName;
                service.fireSessionsChanged(e.providerId, label, { added: [], removed: [] });
            }),
        );
    }

    public registerProvider(
        { id, label, supportsMultipleAccounts }: IWireAuthenticationProviderRegistration,
        proxy: IExtensionAuthenticationProviderProxy,
    ): IDisposable {
        if (!this.options.service.declaredProviders.some((provider) => provider.id === id)) {
            this.options.logger.warn(`Authentication provider ${id} was not declared in the Extension Manifest.`);
        }
        return this.options.service.registerAuthenticationProvider({
            id,
            label,
            supportsMultipleAccounts,
            getSessions: (scopes, account, token) => proxy.getSessions(scopes, account, token),
            createSession: (scopes, account, token) => proxy.createSession(scopes, account, token),
            removeSession: (sessionId) => proxy.removeSession(sessionId),
        });
    }

    public didChangeSessions({ id, added, removed }: IWireAuthenticationProviderSessionsChanged): void {
        const { service } = this.options;
        if (!service.isAuthenticationProviderRegistered(id)) return;
        service.fireSessionsChanged(id, service.getProvider(id).label, { added, removed });
    }

    public getAccounts(
        providerId: string,
        token: ICancellationToken,
    ): Promise<readonly AuthenticationSessionAccount[]> {
        return this.options.service.getAccounts(providerId, token);
    }

    /** Upstream `$getSession`: a session handed out counts as a use of its account. */
    public async getSession(
        request: IWireAuthenticationGetSession,
        token: ICancellationToken,
    ): Promise<AuthenticationSession | undefined> {
        const extensionName = this.options.extensionDisplayName(request.extensionId) ?? request.extensionId;
        const session = await this.doGetSession(request, extensionName, token);
        if (session !== undefined) {
            this.options.usage.addAccountUsage(
                request.providerId,
                session.account.label,
                session.scopes,
                request.extensionId,
                extensionName,
            );
        }
        return session;
    }

    /** Upstream `doGetSession`, step by step. */
    private async doGetSession(
        { providerId, scopes, extensionId, options }: IWireAuthenticationGetSession,
        extensionName: string,
        token: ICancellationToken,
    ): Promise<AuthenticationSession | undefined> {
        validateOptions(options);
        const { service, access } = this.options;
        const sessions = await service.getSessions(providerId, scopes, options.account, token);
        const provider = service.getProvider(providerId);

        if (options.clearSessionPreference === true) access.removeAccountPreference(extensionId, providerId);

        // An account passed in takes precedence over the preference; one session per account per scopes.
        const preferred =
            options.account !== undefined ? sessions[0] : this.preferredSession(extensionId, providerId, sessions);
        const allowed = (session: AuthenticationSession): boolean =>
            access.isAccessAllowed(providerId, session.account.label, extensionId) === true;

        const forceNewSession = !!options.forceNewSession;
        const createIfNone = !!options.createIfNone;
        if (!forceNewSession && sessions.length > 0) {
            if (preferred !== undefined && allowed(preferred)) return preferred;
            if (!provider.supportsMultipleAccounts && allowed(sessions[0])) return sessions[0];
        }

        if (createIfNone || forceNewSession) {
            const recreatingSession = forceNewSession && sessions.length > 0;
            const consent = await this.loginPrompt(
                provider.label,
                extensionName,
                recreatingSession,
                interactiveOptions(options),
                token,
            );
            if (!consent) throw new Error("User did not consent to login.");

            let session: AuthenticationSession;
            if (sessions.length > 0 && !forceNewSession) {
                session =
                    provider.supportsMultipleAccounts && options.account === undefined
                        ? await this.selectSession(
                              providerId,
                              provider.label,
                              extensionId,
                              extensionName,
                              scopes,
                              sessions,
                              token,
                          )
                        : sessions[0];
            } else {
                const accountToCreate = options.account ?? preferred?.account;
                do {
                    session = await service.createSession(providerId, scopes, accountToCreate, token);
                } while (
                    accountToCreate !== undefined &&
                    accountToCreate.label !== session.account.label &&
                    !(await this.continueWithIncorrectAccountPrompt(
                        session.account.label,
                        accountToCreate.label,
                        token,
                    ))
                );
            }
            this.remember(providerId, extensionId, extensionName, session);
            this.requests.updateNewSessionRequests(providerId, [session]);
            return session;
        }

        // Silent flows: without a preference, the only session the extension may access.
        if (preferred === undefined) {
            const valid = sessions.filter(allowed);
            if (valid.length === 1) return valid[0];
        }
        // Passive flows: a request in the status bar's Accounts entry instead of a question.
        if (options.silent !== true) {
            if (sessions.length > 0) {
                this.requests.requestSessionAccess(providerId, scopes, extensionId, extensionName, sessions);
            } else {
                this.requests.requestNewSession(providerId, scopes, extensionId, extensionName);
            }
        }
        return undefined;
    }

    private remember(
        providerId: string,
        extensionId: string,
        extensionName: string,
        session: AuthenticationSession,
    ): void {
        const { access } = this.options;
        access.updateAllowedExtensions(providerId, session.account.label, [
            { id: extensionId, name: extensionName, allowed: true },
        ]);
        access.updateAccountPreference(extensionId, providerId, session.account.label);
    }

    private preferredSession(
        extensionId: string,
        providerId: string,
        sessions: readonly AuthenticationSession[],
    ): AuthenticationSession | undefined {
        const preference = this.options.access.getAccountPreference(extensionId, providerId);
        return sessions.find((session) => session.account.label === preference);
    }

    private async loginPrompt(
        providerLabel: string,
        extensionName: string,
        recreatingSession: boolean,
        interactive: IWireAuthenticationInteractiveOptions | undefined,
        token: ICancellationToken,
    ): Promise<boolean> {
        const message = recreatingSession
            ? `The extension '${extensionName}' wants you to sign in again using ${providerLabel}.`
            : `The extension '${extensionName}' wants to sign in using ${providerLabel}.`;
        const learnMore = interactive?.learnMore;
        const buttons =
            learnMore === undefined ? [ALLOW_LABEL, CANCEL_LABEL] : [ALLOW_LABEL, LEARN_MORE_LABEL, CANCEL_LABEL];
        for (;;) {
            const choice = await this.options.ui.prompt(
                { severity: "info", message, detail: interactive?.detail, buttons },
                token,
            );
            if (token.isCancellationRequested) throw new CancellationError();
            // Index 1 is Learn more when there is a link, Cancel otherwise.
            if (learnMore === undefined || choice !== 1) return choice === 0;
            // Upstream opens the link and asks again.
            this.options.ui.openExternal(learnMore);
        }
    }

    private async continueWithIncorrectAccountPrompt(
        chosenAccountLabel: string,
        requestedAccountLabel: string,
        token: ICancellationToken,
    ): Promise<boolean> {
        const choice = await this.options.ui.prompt(
            {
                severity: "warn",
                message: "Incorrect account detected",
                detail: `The chosen account, ${chosenAccountLabel}, does not match the requested account, ${requestedAccountLabel}.`,
                buttons: [`Keep ${chosenAccountLabel}`, `Login with ${requestedAccountLabel}`, CANCEL_LABEL],
            },
            token,
        );
        if (choice === 0) return true;
        if (choice === 1) return false;
        throw new CancellationError();
    }

    /** Upstream `AuthenticationExtensionsService.selectSession`: only when there are sessions to choose from. */
    private async selectSession(
        providerId: string,
        providerLabel: string,
        extensionId: string,
        extensionName: string,
        scopes: readonly string[],
        available: readonly AuthenticationSession[],
        token: ICancellationToken,
    ): Promise<AuthenticationSession> {
        const { service } = this.options;
        const allAccounts = await service.getAccounts(providerId, token);
        const items: {
            readonly label: string;
            readonly session?: AuthenticationSession;
            readonly account?: AuthenticationSessionAccount;
        }[] = [
            ...distinct(
                [
                    ...available.map((session) => ({ label: session.account.label, session })),
                    ...allAccounts.map((account) => ({ label: account.label, account })),
                ],
                (item) => item.label,
            ),
            { label: SIGN_IN_TO_ANOTHER_ACCOUNT },
        ];
        const index = await this.options.ui.pick(
            {
                title: `The extension '${extensionName}' wants to access a ${providerLabel} account`,
                placeholder: `Select an account for '${extensionName}' to use or Esc to cancel`,
                items: items.map((item) => item.label),
            },
            token,
        );
        if (index === undefined) throw new Error("User did not consent to account access");
        const picked = items[index];
        return picked.session ?? (await service.createSession(providerId, scopes, picked.account, token));
    }
}
