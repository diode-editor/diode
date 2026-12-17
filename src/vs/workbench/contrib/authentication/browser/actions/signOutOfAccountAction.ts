import { type CommandAction, HIDDEN_FROM_PALETTE } from "../../../../../platform/actions/common/commandAction.ts";
import { AuthenticationAccessServiceDIToken } from "../../../../services/authentication/common/authenticationAccessService.ts";
import { AuthenticationServiceDIToken } from "../../../../services/authentication/common/authenticationService.ts";
import { AuthenticationUsageServiceDIToken } from "../../../../services/authentication/common/authenticationUsageService.ts";
import { NotificationServiceDIToken } from "../../../../services/notification/browser/notificationService.ts";

import { type IAccountArgs, SIGN_OUT_OF_ACCOUNT_COMMAND_ID } from "./manageAccountsAction.ts";

function parseAccountArgs(args: unknown): IAccountArgs | undefined {
    const { providerId, accountLabel } = (args ?? {}) as Partial<Record<keyof IAccountArgs, unknown>>;
    if (typeof providerId !== "string" || providerId === "") return undefined;
    if (typeof accountLabel !== "string" || accountLabel === "") return undefined;
    return { providerId, accountLabel };
}

/**
 * Upstream `SignOutOfAccountAction`: the confirmation names the extensions that used the account, then every session
 * of the account goes to the provider's `removeSession` and the account's uses and access are forgotten. Deviation:
 * a provider failing the removal is an error notification (upstream's rejection would only reach the log).
 */
export const signOutOfAccountAction: CommandAction = {
    id: SIGN_OUT_OF_ACCOUNT_COMMAND_ID,
    title: "Sign out of account",
    menus: HIDDEN_FROM_PALETTE,
    async run(accessor, rawArgs) {
        const args = parseAccountArgs(rawArgs);
        if (args === undefined)
            throw new Error("Invalid arguments. Expected: { providerId: string; accountLabel: string }");
        const { providerId, accountLabel } = args;
        const service = accessor.get(AuthenticationServiceDIToken);
        const usage = accessor.get(AuthenticationUsageServiceDIToken);
        const notifications = accessor.get(NotificationServiceDIToken);

        const sessions = (await service.getSessions(providerId)).filter(
            (session) => session.account.label === accountLabel,
        );
        const usages = usage.readAccountUsages(providerId, accountLabel);
        const message =
            usages.length > 0
                ? `The account '${accountLabel}' has been used by: \n\n${usages.map((use) => use.extensionName).join("\n")}\n\n Sign out from these extensions?`
                : `Sign out of '${accountLabel}'?`;
        const { answered } = notifications.show({
            severity: "info",
            message,
            modal: true,
            items: ["Sign Out", "Cancel"],
            closeAffordance: 1,
        });
        if ((await answered) !== 0) return;

        try {
            await Promise.all(sessions.map((session) => service.removeSession(providerId, session.id)));
        } catch (error) {
            notifications.show({
                severity: "error",
                message: error instanceof Error ? error.message : String(error),
                modal: false,
                items: [],
            });
            return;
        }
        usage.removeAccountUsage(providerId, accountLabel);
        accessor.get(AuthenticationAccessServiceDIToken).removeAllowedExtensions(providerId, accountLabel);
    },
};
