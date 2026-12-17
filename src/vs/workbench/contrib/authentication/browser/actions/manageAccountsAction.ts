import type { CommandAction } from "../../../../../platform/actions/common/commandAction.ts";
import { CommandRegistryDIToken } from "../../../../../platform/commands/common/commandRegistry.ts";
import { QuickInputServiceDIToken } from "../../../../browser/parts/quickinput/quickInputService.ts";
import { BACK, pickOne, showQuickPickFlow } from "../../../../browser/parts/quickinput/quickPickFlow.ts";
import type { QuickPickSessionItem } from "../../../../browser/parts/quickinput/quickPickSession.ts";
import {
    type AuthenticationService,
    AuthenticationServiceDIToken,
} from "../../../../services/authentication/common/authenticationService.ts";

export const MANAGE_ACCOUNTS_COMMAND_ID = "workbench.action.manageAccounts";
export const SIGN_OUT_OF_ACCOUNT_COMMAND_ID = "_signOutOfAccount";
export const MANAGE_TRUSTED_EXTENSIONS_COMMAND_ID = "_manageTrustedExtensionsForAccount";

/** The arguments of the account commands (upstream's `{ providerId, accountLabel }`). */
export interface IAccountArgs {
    readonly providerId: string;
    readonly accountLabel: string;
}

/** `undefined` unless both are non-empty strings. */
export function parseAccountArgs(args: unknown): IAccountArgs | undefined {
    const { providerId, accountLabel } = (args ?? {}) as Partial<Record<keyof IAccountArgs, unknown>>;
    if (typeof providerId !== "string" || providerId === "") return undefined;
    if (typeof accountLabel !== "string" || accountLabel === "") return undefined;
    return { providerId, accountLabel };
}

export interface IAccountPickItem extends QuickPickSessionItem {
    readonly providerId: string;
}

/** Every account of every registered provider; the description is the provider's label. */
export async function listAccounts(service: AuthenticationService): Promise<IAccountPickItem[]> {
    const perProvider = await Promise.all(
        service.getProviderIds().map(async (providerId) => {
            const description = service.getProvider(providerId).label;
            const accounts = await service.getAccounts(providerId);
            return accounts.map(({ label }) => ({ label, description, providerId }));
        }),
    );
    return perProvider.flat();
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
                await pickOne(quickInput, {
                    placeholder,
                    items: [{ label: "There are no active accounts." }],
                });
                return;
            }
            const account = await pickOne(quickInput, { placeholder, items: accounts, matchOnDescription: true });
            if (account === undefined) return;

            const actions: IAccountActionItem[] = [
                { label: "Manage Trusted Extensions", commandId: MANAGE_TRUSTED_EXTENSIONS_COMMAND_ID },
                { label: "Sign Out", commandId: SIGN_OUT_OF_ACCOUNT_COMMAND_ID },
            ];
            const action = await showQuickPickFlow(quickInput, {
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
