import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import {
    type IStateDescriptor,
    type IStateStore,
    StateServiceDIToken,
} from "../../../../platform/state/common/iStateService.ts";

/** Upstream `IAccountUsage`. */
export interface IAccountUsage {
    readonly extensionId: string;
    readonly extensionName: string;
    readonly lastUsed: number;
    readonly scopes?: readonly string[];
}

/**
 * Upstream keeps one `StorageScope.APPLICATION` entry per `${providerId}-${accountName}-usages`; our descriptors are
 * static, so the same keys live inside one entry. Outside the profile, as upstream.
 */
export const AUTHENTICATION_USAGE_STATE: IStateDescriptor<Readonly<Record<string, readonly IAccountUsage[]>>> = {
    key: "authentication.accountUsages",
    scope: "application",
    default: {},
};

export const AuthenticationUsageServiceDIToken = token<AuthenticationUsageService>("AuthenticationUsageService");

function usageKey(providerId: string, accountName: string): string {
    return `${providerId}-${accountName}-usages`;
}

/**
 * Upstream `AuthenticationUsageService` without the cache of extensions that use authentication (nothing reads it
 * here): which extensions used an account, with which scopes and when last.
 */
export class AuthenticationUsageService {
    public static dependencies = [StateServiceDIToken] as const;

    public constructor(private readonly state: IStateStore) {}

    public readAccountUsages(providerId: string, accountName: string): readonly IAccountUsage[] {
        const usages: unknown = this.state.get(AUTHENTICATION_USAGE_STATE)[usageKey(providerId, accountName)];
        return Array.isArray(usages) ? (usages as readonly IAccountUsage[]) : [];
    }

    public removeAccountUsage(providerId: string, accountName: string): void {
        const { [usageKey(providerId, accountName)]: _removed, ...rest } = this.state.get(AUTHENTICATION_USAGE_STATE);
        this.state.store(AUTHENTICATION_USAGE_STATE, rest);
    }

    /** One entry per extension (its id lowercased, as `ExtensionIdentifier.toKey`): a new use replaces it. */
    public addAccountUsage(
        providerId: string,
        accountName: string,
        scopes: readonly string[] | undefined,
        extensionId: string,
        extensionName: string,
    ): void {
        const key = extensionId.toLowerCase();
        const usage: IAccountUsage = { extensionId: key, extensionName, scopes, lastUsed: Date.now() };
        const usages = [...this.readAccountUsages(providerId, accountName)];
        const index = usages.findIndex((existing) => existing.extensionId === key);
        if (index === -1) usages.push(usage);
        else usages[index] = usage;
        this.state.store(AUTHENTICATION_USAGE_STATE, {
            ...this.state.get(AUTHENTICATION_USAGE_STATE),
            [usageKey(providerId, accountName)]: usages,
        });
    }
}
