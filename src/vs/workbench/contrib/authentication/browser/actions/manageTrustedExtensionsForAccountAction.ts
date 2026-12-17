import { fromNow } from "../../../../../base/common/date.ts";
import type { CommandAction } from "../../../../../platform/actions/common/commandAction.ts";
import { QuickInputServiceDIToken } from "../../../../browser/parts/quickinput/quickInputService.ts";
import type { QuickPickSessionItem } from "../../../../browser/parts/quickinput/quickPickSession.ts";
import type { IAllowedExtension } from "../../../../services/authentication/common/authentication.ts";
import { AuthenticationAccessServiceDIToken } from "../../../../services/authentication/common/authenticationAccessService.ts";
import { AuthenticationServiceDIToken } from "../../../../services/authentication/common/authenticationService.ts";
import { AuthenticationUsageServiceDIToken } from "../../../../services/authentication/common/authenticationUsageService.ts";
import { ExtensionServiceDIToken } from "../../../../services/extensions/common/extensions.ts";
import { installedExtensionDisplayName } from "../../../../services/extensions/common/extensionUrlHandler.ts";
import { NotificationServiceDIToken } from "../../../../services/notification/browser/notificationService.ts";

import { BACK, showAccountsPick } from "./accountsQuickPick.ts";
import { type IAccountArgs, listAccounts, MANAGE_TRUSTED_EXTENSIONS_COMMAND_ID } from "./manageAccountsAction.ts";

interface ITrustedExtensionItem extends QuickPickSessionItem {
    readonly extension: IAllowedExtension;
}

/**
 * Upstream `ManageTrustedExtensionsForAccountAction`: the extensions that asked for the account, checked when they
 * may use it. Deviations: no "Trusted by Microsoft" group (no `product.json`), and no item buttons ("View extension
 * details", "Manage account preferences"): the quick pick here has no buttons on its rows.
 */
export const manageTrustedExtensionsForAccountAction: CommandAction = {
    id: MANAGE_TRUSTED_EXTENSIONS_COMMAND_ID,
    title: "Accounts: Manage Trusted Extensions For Account",
    shortTitle: "Manage Trusted Extensions For Account",
    async run(accessor, rawArgs) {
        const quickInput = accessor.get(QuickInputServiceDIToken);
        const access = accessor.get(AuthenticationAccessServiceDIToken);
        const usage = accessor.get(AuthenticationUsageServiceDIToken);
        let account = rawArgs as Partial<IAccountArgs> | undefined;
        if (!account?.providerId || !account.accountLabel) {
            const picked = await showAccountsPick(quickInput, {
                placeholder: "Pick an account to manage trusted extensions for",
                items: await listAccounts(accessor.get(AuthenticationServiceDIToken)),
                matchOnDescription: true,
            });
            const item = picked === BACK ? undefined : picked?.[0];
            if (item === undefined) return;
            account = { providerId: item.providerId, accountLabel: item.label };
        }
        const { providerId, accountLabel } = account as IAccountArgs;

        const installed = accessor.get(ExtensionServiceDIToken).extensions;
        const usages = usage.readAccountUsages(providerId, accountLabel);
        const extensions = access.readAllowedExtensions(providerId, accountLabel).flatMap((extension) => {
            // An extension removed from the system is not shown.
            const name = installedExtensionDisplayName(installed, extension.id);
            if (name === undefined) return [];
            const used = usages.filter((use) => use.extensionId === extension.id).map((use) => use.lastUsed);
            return [{ ...extension, name, lastUsed: used.length > 0 ? Math.max(...used) : extension.lastUsed }];
        });
        if (extensions.length === 0) {
            accessor.get(NotificationServiceDIToken).show({
                severity: "info",
                message: "This account has not been used by any extensions.",
                modal: true,
                items: [],
            });
            return;
        }

        const now = Date.now();
        const items: ITrustedExtensionItem[] = extensions
            .sort((a, b) => (b.lastUsed ?? 0) - (a.lastUsed ?? 0))
            .map((extension) => ({
                label: extension.name,
                description:
                    extension.lastUsed === undefined
                        ? "Has not used this account"
                        : `Last used this account ${fromNow(extension.lastUsed, now, true)}`,
                extension,
            }));
        const checked = await showAccountsPick(quickInput, {
            title: "Manage Trusted Extensions",
            placeholder: "Choose which extensions can access this account",
            items,
            canSelectMany: true,
            selectedItems: items.filter((item) => item.extension.allowed !== false),
        });
        if (checked === undefined || checked === BACK) return;
        access.updateAllowedExtensions(
            providerId,
            accountLabel,
            items.map(({ extension }) => ({
                id: extension.id,
                name: extension.name,
                allowed: checked.some((item) => item.extension === extension),
            })),
        );
    },
};
