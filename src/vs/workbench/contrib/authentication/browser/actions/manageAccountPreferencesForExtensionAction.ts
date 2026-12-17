import type { CommandAction } from "../../../../../platform/actions/common/commandAction.ts";
import {
    extensionFriendlyName,
    extensionKey,
} from "../../../../../platform/extensions/common/extensionDependencies.ts";
import type { ServiceAccessor } from "../../../../../platform/instantiation/common/diContainer.ts";
import { ILogServiceDIToken } from "../../../../../platform/log/common/iLogServiceDIToken.ts";
import { QuickInputServiceDIToken } from "../../../../browser/parts/quickinput/quickInputService.ts";
import { BACK, pickOne, showQuickPickFlow } from "../../../../browser/parts/quickinput/quickPickFlow.ts";
import type { QuickPickSessionItem } from "../../../../browser/parts/quickinput/quickPickSession.ts";
import type { AuthenticationSessionAccount } from "../../../../services/authentication/common/authentication.ts";
import { AuthenticationAccessServiceDIToken } from "../../../../services/authentication/common/authenticationAccessService.ts";
import { AuthenticationServiceDIToken } from "../../../../services/authentication/common/authenticationService.ts";
import { AuthenticationUsageServiceDIToken } from "../../../../services/authentication/common/authenticationUsageService.ts";
import { ExtensionServiceDIToken } from "../../../../services/extensions/common/extensions.ts";
import { installedExtensionDisplayName } from "../../../../services/extensions/common/extensionUrlHandler.ts";
import { NotificationServiceDIToken } from "../../../../services/notification/browser/notificationService.ts";

export const MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID = "_manageAccountPreferencesForExtension";

const PICK_TITLE = "Manage Extension Account Preferences";

interface IIdItem extends QuickPickSessionItem {
    readonly id: string;
}

/** An existing account, or "Use a new account..." with the scopes to sign in with. */
type IAccountPreferenceItem = QuickPickSessionItem &
    ({ readonly account: AuthenticationSessionAccount } | { readonly scopes: readonly string[] });

async function pickId(
    accessor: ServiceAccessor,
    placeholder: string,
    items: readonly IIdItem[],
): Promise<string | undefined> {
    const picked = await pickOne(accessor.get(QuickInputServiceDIToken), { title: PICK_TITLE, placeholder, items });
    return picked?.id;
}

/** Upstream `getProvidersWithAccess`: the providers with an account the extension may use. */
async function providersWithAccess(accessor: ServiceAccessor, extensionId: string): Promise<string[]> {
    const service = accessor.get(AuthenticationServiceDIToken);
    const access = accessor.get(AuthenticationAccessServiceDIToken);
    const withAccess = await Promise.all(
        service.getProviderIds().map(async (providerId) => {
            try {
                const accounts = await service.getAccounts(providerId);
                return accounts.some(
                    (account) => access.isAccessAllowed(providerId, account.label, extensionId) === true,
                );
                // Stryker disable next-line BlockStatement: equivalent, an empty catch yields undefined, which the filter drops as it drops false
            } catch {
                // Upstream skips a provider that fails.
                return false;
            }
        }),
    );
    return service.getProviderIds().filter((_, i) => withAccess[i]);
}

/**
 * Upstream `ManageAccountPreferencesForExtensionAction`: which account of a provider an extension gets from a
 * `getSession` without `account`. The new preference reaches only that extension, as `onDidChangeSessions`.
 */
export const manageAccountPreferencesForExtensionAction: CommandAction = {
    id: MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID,
    title: "Accounts: Manage Extension Account Preferences...",
    shortTitle: "Manage Extension Account Preferences...",
    run: (accessor, extensionIdArg, providerIdArg) =>
        manageAccountPreferences(
            accessor,
            typeof extensionIdArg === "string" ? extensionIdArg : undefined,
            typeof providerIdArg === "string" ? providerIdArg : undefined,
        ),
};

async function manageAccountPreferences(
    accessor: ServiceAccessor,
    extensionIdArg: string | undefined,
    providerIdArg: string | undefined,
): Promise<void> {
    const service = accessor.get(AuthenticationServiceDIToken);
    const access = accessor.get(AuthenticationAccessServiceDIToken);
    const notifications = accessor.get(NotificationServiceDIToken);
    const installed = accessor.get(ExtensionServiceDIToken).extensions;

    let extensionId = extensionIdArg;
    if (!extensionId) {
        const providerIds = service.getProviderIds();
        const items = installed
            .filter((extension) =>
                providerIds.some((providerId) => access.getAccountPreference(extension.id, providerId) !== undefined),
            )
            .map((extension) => ({
                label: extensionFriendlyName(extension.id, extension.manifest),
                id: extension.id,
            }))
            .sort((a, b) => a.label.localeCompare(b.label));
        extensionId = await pickId(accessor, "Select an extension to manage account preferences for", items);
    }
    if (!extensionId) return;
    const extensionName = installedExtensionDisplayName(installed, extensionId);
    if (extensionName === undefined) throw new Error(`No extension with id ${extensionId}`);

    let providerId = providerIdArg;
    if (!providerId) {
        const providers = await providersWithAccess(accessor, extensionId);
        if (providers.length === 0) {
            notifications.show({
                severity: "info",
                message: "This extension has not used any accounts yet.",
                modal: true,
                items: [],
            });
            return;
        }
        providerId =
            providers.length === 1
                ? providers[0]
                : await pickId(
                      accessor,
                      "Select an authentication provider to manage account preferences for",
                      providers.map((id) => ({ label: service.getProvider(id).label, id })),
                  );
        if (providerId === undefined) return;
    }

    const accounts = await service.getAccounts(providerId);
    const current = access.getAccountPreference(extensionId, providerId);
    const items: IAccountPreferenceItem[] = accounts.map((account) => ({
        label: account.label,
        account,
        ...(account.label === current ? { description: "Current account" } : {}),
    }));
    const provider = service.getProvider(providerId);
    if (provider.supportsMultipleAccounts) {
        // The scopes of the extension's last use of any account: the new account is signed in with them.
        const key = extensionKey(extensionId);
        const usage = accessor.get(AuthenticationUsageServiceDIToken);
        const lastUsedScopes = accounts
            .flatMap((account) => usage.readAccountUsages(provider.id, account.label))
            .filter((use) => use.extensionId === key)
            .sort((a, b) => b.lastUsed - a.lastUsed)[0]?.scopes;
        if (lastUsedScopes !== undefined) {
            items.push({ label: "Use a new account...", scopes: lastUsedScopes, separatorLabel: "" });
        }
    }

    const picked = await showQuickPickFlow(accessor.get(QuickInputServiceDIToken), {
        title: `'${extensionName}' Account Preferences For This Workspace`,
        placeholder: `Manage '${extensionName}' account preferences for ${provider.label}...`,
        items,
        ...(items.length === 0
            ? { validationMessage: "No accounts are currently used by this extension.", back: true }
            : {}),
    });
    // Upstream starts over from the extension pick.
    if (picked === BACK) {
        await manageAccountPreferences(accessor, undefined, undefined);
        return;
    }
    const item = picked?.[0];
    if (item === undefined) return;
    let account: AuthenticationSessionAccount;
    if ("account" in item) account = item.account;
    else {
        try {
            account = (await service.createSession(provider.id, [...item.scopes])).account;
        } catch (error) {
            accessor.get(ILogServiceDIToken).createLogger("extensions").error(String(error));
            return;
        }
    }
    if (account.label === current) return;
    access.updateAccountPreference(extensionId, provider.id, account.label);
}
