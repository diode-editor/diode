import type { ICancellationToken } from "../../../../base/common/cancellation.ts";
import type {
    IWireAuthenticationSession,
    IWireAuthenticationSessionAccount,
} from "../../../api/common/authenticationWireTypes.ts";

export type AuthenticationSession = IWireAuthenticationSession;

export type AuthenticationSessionAccount = IWireAuthenticationSessionAccount;

/** Upstream `IAuthenticationProvider`: here always a provider of an extension, reached over RPC. */
export interface IAuthenticationProvider {
    readonly id: string;
    readonly label: string;
    readonly supportsMultipleAccounts: boolean;
    /** `scopes` absent: every session of the provider. */
    getSessions(
        scopes: readonly string[] | undefined,
        account: AuthenticationSessionAccount | undefined,
        token: ICancellationToken,
    ): Promise<readonly AuthenticationSession[]>;
    createSession(
        scopes: readonly string[],
        account: AuthenticationSessionAccount | undefined,
        token: ICancellationToken,
    ): Promise<AuthenticationSession>;
    removeSession(sessionId: string): Promise<void>;
}

/** Upstream `AuthenticationProviderInformation` of `contributes.authentication`. */
export interface IAuthenticationProviderInformation {
    readonly id: string;
    readonly label: string;
}

/** Upstream `AllowedExtension`, without `trusted`: there is no `product.json` with trusted extensions. */
export interface IAllowedExtension {
    /** Lowercased, as `ExtensionIdentifier.toKey`. */
    readonly id: string;
    readonly name: string;
    readonly allowed?: boolean;
    readonly lastUsed?: number;
}

/** Upstream's texts (`authentication.missingId` / `missingLabel` / `idConflict`). */
export function parseAuthenticationContributions(
    contributions: readonly { readonly extensionId: string; readonly authentication: unknown }[],
    report: (extensionId: string, message: string) => void,
): IAuthenticationProviderInformation[] {
    const declared: IAuthenticationProviderInformation[] = [];
    for (const { extensionId, authentication } of contributions) {
        if (!Array.isArray(authentication)) continue;
        for (const value of authentication as readonly unknown[]) {
            const { id, label } = (value ?? {}) as Partial<Record<"id" | "label", unknown>>;
            if (typeof id !== "string" || id.trim() === "") {
                report(extensionId, "An authentication contribution must specify an id.");
                continue;
            }
            if (typeof label !== "string" || label.trim() === "") {
                report(extensionId, "An authentication contribution must specify a label.");
                continue;
            }
            if (declared.some((provider) => provider.id === id)) {
                report(extensionId, `This authentication id '${id}' has already been registered`);
                continue;
            }
            declared.push({ id, label });
        }
    }
    return declared;
}
