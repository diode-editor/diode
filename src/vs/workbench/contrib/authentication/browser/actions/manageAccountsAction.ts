import type { CommandAction } from "../../../../../platform/actions/common/commandAction.ts";
import { CommandRegistryDIToken } from "../../../../../platform/commands/common/commandRegistry.ts";
import { QuickInputServiceDIToken } from "../../../../browser/parts/quickinput/quickInputService.ts";
import type { QuickPickSessionItem } from "../../../../browser/parts/quickinput/quickPickSession.ts";
import {
    type AuthenticationService,
    AuthenticationServiceDIToken,
} from "../../../../services/authentication/common/authenticationService.ts";

import { BACK, showAccountsPick } from "./accountsQuickPick.ts";

export const MANAGE_ACCOUNTS_COMMAND_ID = "workbench.action.manageAccounts";
export const SIGN_OUT_OF_ACCOUNT_COMMAND_ID = "_signOutOfAccount";
export const MANAGE_TRUSTED_EXTENSIONS_COMMAND_ID = "_manageTrustedExtensionsForAccount";

/** The arguments of the account commands (upstream's `{ providerId, accountLabel }`). */
export interface IAccountArgs {
    readonly providerId: string;
    readonly accountLabel: string;
}

export interface IAccountPickItem extends QuickPickSessionItem {
    readonly providerId: string;
}

/** Every account of every registered provider; the description is the provider's label. */
export async function listAccounts(service: AuthenticationService): Promise<IAccountPickItem[]> {
    const accounts: IAccountPickItem[] = [];
    for (const providerId of service.getProviderIds()) {
        const provider = service.getProvider(providerId);
        for (const { label } of await service.getAccounts(providerId)) {
            accounts.push({ label, description: provider.label, providerId });
        }
    }
    return accounts;
}

interface IAccountActionItem extends QuickPickSessionItem {
    readonly commandId: string;
}

/**
 * Upstream `ManageAccountsAction`. No "Manage Trusted MCP Servers" (no provider has authorization servers here)
 * and no `canSignOut` (there is no signed-in settings-sync session to protect).
 */
export const manageAccountsAction: CommandAction = {
    id: MANAGE_ACCOUNTS_COMMAND_ID,
    title: "Accounts: Manage Accounts",
    shortTitle: "Manage Accounts",
    async run(accessor) {
        const quickInput = accessor.get(QuickInputServiceDIToken);
        const service = accessor.get(AuthenticationServiceDIToken);
        const commands = accessor.get(CommandRegistryDIToken);
        const placeholder = "Select an account to manage";
        for (;;) {
            const accounts = await listAccounts(service);
            if (accounts.length === 0) {
                await showAccountsPick(quickInput, {
                    placeholder,
                    items: [{ label: "There are no active accounts." }],
                });
                return;
            }
            const picked = await showAccountsPick(quickInput, {
                placeholder,
                items: accounts,
                matchOnDescription: true,
            });
            const account = picked === BACK ? undefined : picked?.[0];
            if (account === undefined) return;

            const actions: IAccountActionItem[] = [
                { label: "Manage Trusted Extensions", commandId: MANAGE_TRUSTED_EXTENSIONS_COMMAND_ID },
                { label: "Sign Out", commandId: SIGN_OUT_OF_ACCOUNT_COMMAND_ID },
            ];
            const action = await showAccountsPick(quickInput, {
                title: `Manage '${account.label}'`,
                placeholder: "Select an action",
                items: actions,
                back: true,
            });
            if (action === BACK) continue;
            const chosen = action?.[0];
            if (chosen === undefined) return;
            const args: IAccountArgs = { providerId: account.providerId, accountLabel: account.label };
            await commands.execute(chosen.commandId, args);
            return;
        }
    },
};
