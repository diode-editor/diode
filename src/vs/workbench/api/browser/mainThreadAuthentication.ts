import type { ICancellationToken } from "../../../base/common/cancellation.ts";
import { CancellationError } from "../../../base/common/errorSerialization.ts";
import { Disposable, type IDisposable } from "../../../base/common/lifecycle.ts";
import type { ILogger } from "../../../platform/log/common/iLogger.ts";
import type {
    AuthenticationSession,
    AuthenticationSessionAccount,
} from "../../services/authentication/common/authentication.ts";
import type { AuthenticationAccessService } from "../../services/authentication/common/authenticationAccessService.ts";
import type { AuthenticationService } from "../../services/authentication/common/authenticationService.ts";
import type {
    IWireAuthenticationGetSession,
    IWireAuthenticationGetSessionOptions,
    IWireAuthenticationInteractiveOptions,
    IWireAuthenticationProviderRegistration,
    IWireAuthenticationSessionsChanged,
} from "../common/authenticationWireTypes.ts";
import type {
    IExtensionAuthenticationProviderProxy,
    IExtensionAuthenticationSink,
} from "../common/iExtensionAuthenticationSink.ts";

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
        if (
            options[first] !== undefined &&
            options[first] !== false &&
            options[second] !== undefined &&
            options[second] !== false
        ) {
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

    public constructor(private readonly options: IMainThreadAuthenticationOptions) {
        super();
        const { service, access } = options;
        this.onDidChangeSessions = (listener: (e: IWireAuthenticationSessionsChanged) => unknown): IDisposable =>
            service.onDidChangeSessions((e) => listener({ id: e.providerId, label: e.label }));
        // Upstream `authenticationService.ts:121-133`: extensions wait for the event to learn they got access.
        this.register(
            access.onDidChangeExtensionSessionAccess((e) => {
                const label = service.isAuthenticationProviderRegistered(e.providerId)
                    ? service.getProvider(e.providerId).label
                    : e.accountName;
                service.fireSessionsChanged(e.providerId, label);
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

    public didChangeSessions(providerId: string): void {
        const { service } = this.options;
        if (!service.isAuthenticationProviderRegistered(providerId)) return;
        service.fireSessionsChanged(providerId, service.getProvider(providerId).label);
    }

    public async ensureProvider(providerId: string, token: ICancellationToken): Promise<void> {
        await this.options.service.ensureProvider(providerId, token);
    }

    public getAccounts(
        providerId: string,
        token: ICancellationToken,
    ): Promise<readonly AuthenticationSessionAccount[]> {
        return this.options.service.getAccounts(providerId, token);
    }

    /** Upstream `doGetSession`, step by step. */
    public async getSession(
        { providerId, scopes, extensionId, options }: IWireAuthenticationGetSession,
        token: ICancellationToken,
    ): Promise<AuthenticationSession | undefined> {
        validateOptions(options);
        const { service, access } = this.options;
        const extensionName = this.options.extensionDisplayName(extensionId) ?? extensionId;
        const sessions = await service.getSessions(providerId, scopes, options.account, token);
        const provider = service.getProvider(providerId);

        if (options.clearSessionPreference === true) access.removeAccountPreference(extensionId, providerId);

        // An account passed in takes precedence over the preference; one session per account per scopes.
        const preferred =
            options.account !== undefined ? sessions[0] : this.preferredSession(extensionId, providerId, sessions);
        const allowed = (session: AuthenticationSession): boolean =>
            access.isAccessAllowed(providerId, session.account.label, extensionId) === true;

        const forceNewSession = options.forceNewSession !== undefined && options.forceNewSession !== false;
        const createIfNone = options.createIfNone !== undefined && options.createIfNone !== false;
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
            return session;
        }

        // Silent flows: without a preference, the only session the extension may access.
        if (preferred === undefined) {
            const valid = sessions.filter(allowed);
            if (valid.length === 1) return valid[0];
        }
        // Passive requests (the Accounts badge) come with 02-auth-requests-statusbar.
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
        return preference === undefined ? undefined : sessions.find((session) => session.account.label === preference);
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
            if (learnMore === undefined || buttons[choice ?? -1] !== LEARN_MORE_LABEL) return choice === 0;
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
        if (choice === undefined || choice === 2) throw new CancellationError();
        return choice === 0;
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
        }[] = [];
        for (const session of available) {
            if (!items.some((item) => item.label === session.account.label))
                items.push({ label: session.account.label, session });
        }
        for (const account of allAccounts) {
            if (!items.some((item) => item.label === account.label)) items.push({ label: account.label, account });
        }
        items.push({ label: SIGN_IN_TO_ANOTHER_ACCOUNT });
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
