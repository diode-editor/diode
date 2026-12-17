import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAccountsHarness, type IAccountsHarness } from "../../../../../../TestUtils/accountsHarness.ts";

import { GET_CODE_EXCHANGE_PROXY_ENDPOINTS_COMMAND_ID } from "./getCodeExchangeProxyEndpointsAction.ts";

describe("workbench.getCodeExchangeProxyEndpoints — upstream's desktop answer", () => {
    let h: IAccountsHarness;

    beforeEach(async () => {
        h = await createAccountsHarness([]);
    });

    afterEach(() => {
        h.dispose();
    });

    it("resolves to no endpoints instead of rejecting, and is not in the palette", async () => {
        const { done } = await h.run(GET_CODE_EXCHANGE_PROXY_ENDPOINTS_COMMAND_ID);
        await expect(done).resolves.toBeUndefined();

        await h.run("workbench.action.showCommands", "Code Exchange");
        expect(h.screen()).not.toContain("Get Code Exchange Proxy Endpoints");
    });
});
