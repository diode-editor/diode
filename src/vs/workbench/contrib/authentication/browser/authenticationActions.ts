import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";

import { getCodeExchangeProxyEndpointsAction } from "./actions/getCodeExchangeProxyEndpointsAction.ts";
import { manageAccountPreferencesForExtensionAction } from "./actions/manageAccountPreferencesForExtensionAction.ts";
import { manageAccountsAction } from "./actions/manageAccountsAction.ts";
import { manageTrustedExtensionsForAccountAction } from "./actions/manageTrustedExtensionsForAccountAction.ts";
import { signOutOfAccountAction } from "./actions/signOutOfAccountAction.ts";

/** Upstream `authentication.contribution.ts:25-28,91-97`, without the MCP actions. */
export const AUTHENTICATION_ACTIONS: readonly CommandAction[] = [
    manageAccountsAction,
    signOutOfAccountAction,
    manageTrustedExtensionsForAccountAction,
    manageAccountPreferencesForExtensionAction,
    getCodeExchangeProxyEndpointsAction,
];
