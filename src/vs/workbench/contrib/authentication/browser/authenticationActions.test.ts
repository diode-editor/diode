import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAccountsHarness, type IAccountsHarness } from "../../../../../TestUtils/accountsHarness.ts";

describe("AUTHENTICATION_ACTIONS — the account commands in the palette", () => {
    let h: IAccountsHarness;

    beforeEach(async () => {
        h = await createAccountsHarness([]);
    });

    afterEach(() => {
        h.dispose();
    });

    it("three commands under the Accounts category; signing out only from Manage Accounts", async () => {
        await h.run("workbench.action.showCommands", "account");
        const screen = h.screen();
        expect(screen).toContain("Accounts: Manage Accounts");
        expect(screen).toContain("Accounts: Manage Trusted Extensions For Account");
        expect(screen).toContain("Accounts: Manage Extension Account Preferences...");
        expect(screen).not.toContain("Sign out of account");
    });
});
