// Wire types of `vscode.authentication` (upstream `MainThreadAuthenticationShape` / `ExtHostAuthenticationShape`).
// Sessions come from extension code: every receiving side parses them before trusting the shape.

export interface IWireAuthenticationSessionAccount {
    readonly id: string;
    readonly label: string;
}

export interface IWireAuthenticationSession {
    readonly id: string;
    readonly accessToken: string;
    readonly idToken?: string;
    readonly account: IWireAuthenticationSessionAccount;
    readonly scopes: readonly string[];
}

/** Upstream `$registerAuthenticationProvider` without the dynamic (MCP) fields. */
export interface IWireAuthenticationProviderRegistration {
    readonly id: string;
    readonly label: string;
    readonly supportsMultipleAccounts: boolean;
}

export interface IWireAuthenticationProviderId {
    readonly id: string;
}

/** Subprocess → host `$sendDidChangeSessions`: the provider's own event; the host drops the requests it settles. */
export interface IWireAuthenticationProviderSessionsChanged {
    readonly id: string;
    readonly added: readonly IWireAuthenticationSession[];
    readonly removed: readonly IWireAuthenticationSession[];
}

/** Host → subprocess `$onDidChangeAuthenticationSessions`. */
export interface IWireAuthenticationSessionsChanged {
    readonly id: string;
    readonly label: string;
    /** Upstream `extensionIdFilter`, lowercased: only these extensions hear it (an account preference changed). */
    readonly extensionIds?: readonly string[];
}

/** Host → subprocess `$removeSession`. */
export interface IWireAuthenticationRemoveSession {
    readonly id: string;
    readonly sessionId: string;
}

/** Host → subprocess `$getSessions`; `scopes: null` means every session of the provider. */
export interface IWireAuthenticationGetSessions {
    readonly id: string;
    readonly scopes: readonly string[] | null;
    readonly account?: IWireAuthenticationSessionAccount;
}

export interface IWireAuthenticationCreateSession {
    readonly id: string;
    readonly scopes: readonly string[];
    readonly account?: IWireAuthenticationSessionAccount;
}

/** `learnMore` is a URI string. */
export interface IWireAuthenticationInteractiveOptions {
    readonly detail?: string;
    readonly learnMore?: string;
}

/** Upstream `AuthenticationGetSessionOptions` without `authorizationServer`. */
export interface IWireAuthenticationGetSessionOptions {
    readonly createIfNone?: boolean | IWireAuthenticationInteractiveOptions;
    readonly forceNewSession?: boolean | IWireAuthenticationInteractiveOptions;
    readonly silent?: boolean;
    readonly clearSessionPreference?: boolean;
    readonly account?: IWireAuthenticationSessionAccount;
}

/** Subprocess → host `$getSession`; the extension id is the caller's, taken from the API owner. */
export interface IWireAuthenticationGetSession {
    readonly providerId: string;
    readonly scopes: readonly string[];
    readonly extensionId: string;
    readonly options: IWireAuthenticationGetSessionOptions;
}

function record(raw: unknown): Record<string, unknown> {
    return typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
}

function isStringArray(value: unknown): value is readonly string[] {
    return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export function parseWireAuthenticationAccount(raw: unknown): IWireAuthenticationSessionAccount | null {
    const { id, label } = record(raw);
    return typeof id === "string" && typeof label === "string" ? { id, label } : null;
}

/** `null` for anything that is not a session: the extension's provider may return garbage. */
export function parseWireAuthenticationSession(raw: unknown): IWireAuthenticationSession | null {
    const { id, accessToken, idToken, account, scopes } = record(raw);
    const parsedAccount = parseWireAuthenticationAccount(account);
    if (typeof id !== "string" || typeof accessToken !== "string" || parsedAccount === null) return null;
    // Upstream does not check the provider's answer: missing scopes are no scopes, not a lost session.
    if (scopes !== undefined && !isStringArray(scopes)) return null;
    return {
        id,
        accessToken,
        ...(typeof idToken === "string" ? { idToken } : {}),
        account: parsedAccount,
        scopes: scopes === undefined ? [] : [...scopes],
    };
}

export function parseWireAuthenticationSessions(raw: unknown): IWireAuthenticationSession[] {
    if (!Array.isArray(raw)) return [];
    return (raw as unknown[])
        .map(parseWireAuthenticationSession)
        .filter((session): session is IWireAuthenticationSession => session !== null);
}

export function parseWireAuthenticationProviderRegistration(
    raw: unknown,
): IWireAuthenticationProviderRegistration | null {
    const { id, label, supportsMultipleAccounts } = record(raw);
    if (typeof id !== "string" || id === "" || typeof label !== "string") return null;
    return { id, label, supportsMultipleAccounts: supportsMultipleAccounts === true };
}

export function parseWireAuthenticationProviderId(raw: unknown): string | null {
    const { id } = record(raw);
    return typeof id === "string" && id !== "" ? id : null;
}

/** Sessions that are not sessions drop out, as in {@link parseWireAuthenticationSessions}. */
export function parseWireAuthenticationProviderSessionsChanged(
    raw: unknown,
): IWireAuthenticationProviderSessionsChanged | null {
    const { added, removed } = record(raw);
    const id = parseWireAuthenticationProviderId(raw);
    if (id === null) return null;
    return { id, added: parseWireAuthenticationSessions(added), removed: parseWireAuthenticationSessions(removed) };
}

function parseInteractive(raw: unknown): boolean | IWireAuthenticationInteractiveOptions | undefined {
    if (typeof raw === "boolean") return raw;
    if (typeof raw !== "object" || raw === null) return undefined;
    const { detail, learnMore } = raw as Record<string, unknown>;
    return {
        ...(typeof detail === "string" ? { detail } : {}),
        ...(typeof learnMore === "string" ? { learnMore } : {}),
    };
}

export function parseWireAuthenticationGetSession(raw: unknown): IWireAuthenticationGetSession | null {
    const { providerId, scopes, extensionId, options } = record(raw);
    if (typeof providerId !== "string" || typeof extensionId !== "string" || !isStringArray(scopes)) return null;
    const o = record(options);
    const createIfNone = parseInteractive(o.createIfNone);
    const forceNewSession = parseInteractive(o.forceNewSession);
    const account = parseWireAuthenticationAccount(o.account);
    return {
        providerId,
        scopes: [...scopes],
        extensionId,
        options: {
            ...(createIfNone !== undefined ? { createIfNone } : {}),
            ...(forceNewSession !== undefined ? { forceNewSession } : {}),
            ...(o.silent === true ? { silent: true } : {}),
            ...(o.clearSessionPreference === true ? { clearSessionPreference: true } : {}),
            ...(account !== null ? { account } : {}),
        },
    };
}

export function parseWireAuthenticationGetSessions(raw: unknown): IWireAuthenticationGetSessions | null {
    const { id, scopes, account } = record(raw);
    if (typeof id !== "string" || (scopes !== null && !isStringArray(scopes))) return null;
    const parsedAccount = parseWireAuthenticationAccount(account);
    return { id, scopes, ...(parsedAccount !== null ? { account: parsedAccount } : {}) };
}

export function parseWireAuthenticationCreateSession(raw: unknown): IWireAuthenticationCreateSession | null {
    const { id, scopes, account } = record(raw);
    if (typeof id !== "string" || !isStringArray(scopes)) return null;
    const parsedAccount = parseWireAuthenticationAccount(account);
    return { id, scopes, ...(parsedAccount !== null ? { account: parsedAccount } : {}) };
}

export function parseWireAuthenticationSessionsChanged(raw: unknown): IWireAuthenticationSessionsChanged | null {
    const { id, label, extensionIds } = record(raw);
    if (typeof id !== "string" || typeof label !== "string") return null;
    return { id, label, ...(isStringArray(extensionIds) ? { extensionIds: [...extensionIds] } : {}) };
}

export function parseWireAuthenticationRemoveSession(raw: unknown): IWireAuthenticationRemoveSession | null {
    const { id, sessionId } = record(raw);
    return typeof id === "string" && typeof sessionId === "string" ? { id, sessionId } : null;
}
