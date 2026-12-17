import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    accountSession,
    createAccountsHarness,
    type IAccountsHarness,
    installedExtension,
} from "../../../../../../TestUtils/accountsHarness.ts";
import { QuickInputServiceDIToken } from "../../../../browser/parts/quickinput/quickInputService.ts";
import { AuthenticationServiceDIToken } from "../../../../services/authentication/common/authenticationService.ts";

import { MANAGE_ACCOUNTS_COMMAND_ID } from "./manageAccountsAction.ts";

describe("Accounts: Manage Accounts — upstream's ManageAccountsAction on the frame", () => {
    let h: IAccountsHarness;

    beforeEach(async () => {
        h = await createAccountsHarness([installedExtension("pub.a", "Ext A")]);
    });

    afterEach(() => {
        h.dispose();
    });

    it("no accounts: a pick with upstream's single item; choosing it does nothing", async () => {
        // Declared but not started: upstream lists only the registered providers.
        h.container.get(AuthenticationServiceDIToken).setDeclaredProviders([{ id: "idle", label: "Idle Cloud" }]);
        const { done } = await h.run(MANAGE_ACCOUNTS_COMMAND_ID);
        expect(h.screen()).toContain("There are no active accounts.");
        expect(h.screen()).toContain("Select an account to manage");
        await h.press("Enter");
        await done;
        expect(h.screen()).not.toContain("There are no active accounts.");
    });

    it("the accounts of every registered provider, the provider's label beside each; the label filters too", async () => {
        h.registerProvider("p", "Demo Cloud", {
            multi: true,
            sessions: [accountSession("alice"), accountSession("bob")],
        });
        h.registerProvider("q", "Other Cloud", { sessions: [accountSession("carol")] });
        const { done } = await h.run(MANAGE_ACCOUNTS_COMMAND_ID);
        expect(h.row("alice")).toContain("Demo Cloud");
        expect(h.row("bob")).toContain("Demo Cloud");
        expect(h.row("carol")).toContain("Other Cloud");

        await h.type("other");
        expect(h.screen()).toContain("carol");
        expect(h.screen()).not.toContain("alice");
        await h.press("Escape");
        await expect(done).resolves.toBeUndefined();
    });

    it("an account opens its actions; Back returns to the list, Escape ends it", async () => {
        h.registerProvider("p", "Demo Cloud", {
            multi: true,
            sessions: [accountSession("alice"), accountSession("bob")],
        });
        const { done } = await h.run(MANAGE_ACCOUNTS_COMMAND_ID);
        await h.press("ArrowDown", "Enter");
        expect(h.screen()).toContain("Manage 'bob'");
        expect(h.screen()).toContain("Select an action");
        const rows = h.screen().split("\n");
        const trusted = rows.findIndex((row) => row.includes("Manage Trusted Extensions"));
        expect(trusted).toBeGreaterThan(-1);
        expect(trusted).toBeLessThan(rows.findIndex((row) => row.includes("Sign Out")));

        h.container.get(QuickInputServiceDIToken).backOpen();
        await h.press();
        expect(h.screen()).toContain("Select an account to manage");
        expect(h.screen()).not.toContain("Manage 'bob'");

        await h.press("Enter");
        expect(h.screen()).toContain("Manage 'alice'");
        await h.press("Escape");
        await done;
        expect(h.screen()).not.toContain("Manage 'alice'");
    });

    it("Sign Out runs _signOutOfAccount for the account: its confirmation comes up", async () => {
        h.registerProvider("p", "Demo Cloud", { sessions: [accountSession("alice")] });
        const { done } = await h.run(MANAGE_ACCOUNTS_COMMAND_ID);
        await h.press("Enter", "ArrowDown", "Enter");
        expect(h.notifications.at(-1)).toMatchObject({ message: "Sign out of 'alice'?", modal: true });
        expect(h.screen()).toContain("Sign out of 'alice'?");
        await h.press("Escape");
        await expect(done).resolves.toBeUndefined();
    });

    it("Manage Trusted Extensions runs _manageTrustedExtensionsForAccount for the account", async () => {
        h.registerProvider("p", "Demo Cloud", { sessions: [accountSession("alice")] });
        h.ui.onPrompt = () => 0;
        await h.getSession("pub.a", "p", { createIfNone: true });
        await h.run(MANAGE_ACCOUNTS_COMMAND_ID);
        await h.press("Enter", "Enter");
        expect(h.screen()).toContain("Choose which extensions can access this account");
        expect(h.screen()).toContain("Ext A");
    });
});
