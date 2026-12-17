import { type CommandAction, HIDDEN_FROM_PALETTE } from "../../../../../platform/actions/common/commandAction.ts";

export const GET_CODE_EXCHANGE_PROXY_ENDPOINTS_COMMAND_ID = "workbench.getCodeExchangeProxyEndpoints";

/**
 * Upstream `authentication.contribution.ts:25-28`: the code exchange proxies of the web embedder
 * (`IWorkbenchConstructionOptions.codeExchangeProxyEndpoints`), which the desktop never has. The built-in GitHub
 * Authentication asks for them before any sign-in flow; without the command each flow fails on the rejection.
 */
export const getCodeExchangeProxyEndpointsAction: CommandAction = {
    id: GET_CODE_EXCHANGE_PROXY_ENDPOINTS_COMMAND_ID,
    title: "Get Code Exchange Proxy Endpoints",
    menus: HIDDEN_FROM_PALETTE,
    run: () => undefined,
};
