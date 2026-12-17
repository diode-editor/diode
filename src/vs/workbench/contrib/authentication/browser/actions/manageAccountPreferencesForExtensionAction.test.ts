import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    accountSession,
    createAccountsHarness,
    type IAccountsHarness,
    installedExtension,
} from "../../../../../../TestUtils/accountsHarness.ts";
import { ILogServiceDIToken } from "../../../../../platform/log/common/iLogServiceDIToken.ts";
import { QuickInputServiceDIToken } from "../../../../browser/parts/quickinput/quickInputService.ts";
import { AuthenticationAccessServiceDIToken } from "../../../../services/authentication/common/authenticationAccessService.ts";
import { AuthenticationUsageServiceDIToken } from "../../../../services/authentication/common/authenticationUsageService.ts";

import { MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID } from "./manageAccountPreferencesForExtensionAction.ts";

const A = "pub.a";
const B = "pub.b";
const C = "pub.c";

describe("Accounts: Manage Extension Account Preferences... — upstream's action on the frame", () => {
    let h: IAccountsHarness;

    beforeEach(async () => {
        h = await createAccountsHarness([
            installedExtension(B, "Ext B"),
            installedExtension(A, "Ext A"),
            installedExtension(C, "Ext C"),
        ]);
    });

    afterEach(() => {
        h.dispose();
    });

    /** A multi-account provider; Ext A signed in to alice (preferred) and may use bob too. */
    async function twoAccounts() {
        const provider = h.registerProvider("p", "Demo Cloud", {
            multi: true,
            sessions: [accountSession("alice"), accountSession("bob")],
        });
        h.ui.onPrompt = () => 0;
        h.ui.onPick = () => 0;
        await h.getSession(A, "p", { createIfNone: true });
        h.container
            .get(AuthenticationAccessServiceDIToken)
            .updateAllowedExtensions("p", "bob", [{ id: A, name: "Ext A", allowed: true }]);
        return provider;
    }

    it("without arguments: the extensions with a preference, by name; then the accounts of its only provider", async () => {
        await twoAccounts();
        h.container.get(AuthenticationAccessServiceDIToken).updateAccountPreference(B, "p", "bob");
        // A preference for one provider is enough.
        h.registerProvider("q", "Other Cloud", { sessions: [accountSession("carol")] });
        // Arguments that are not ids are no arguments.
        const { done } = await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, 1, 2);
        expect(h.screen()).toContain("Manage Extension Account Preferences");
        expect(h.screen()).toContain("Select an extension to manage account preferences for");
        expect(h.screen()).not.toContain("Ext C");
        expect(h.screen().indexOf("Ext A")).toBeLessThan(h.screen().indexOf("Ext B"));

        await h.press("Enter");
        expect(h.screen()).toContain("'Ext A' Account Preferences For This Workspace");
        expect(h.screen()).toContain("Manage 'Ext A' account preferences for Demo Cloud...");
        expect(h.row("alice")).toContain("Current account");
        expect(h.row("bob")).not.toContain("Current account");
        // The last use's scopes are known: a new account can be signed in with them, under an unlabeled separator.
        const newAccount = h.row("Use a new account...");
        expect(newAccount?.replace("Use a new account...", "")).not.toMatch(/[A-Za-z]/);
        await h.press("Escape");
        await done;
    });

    it("another account: the extension's next getSession without an account gets it; only it hears of the change", async () => {
        await twoAccounts();
        const changes = vi.fn();
        h.sink.onDidChangeSessions(changes);
        const { done } = await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, A, "p");
        await h.press("ArrowDown", "Enter");
        await done;
        expect(h.container.get(AuthenticationAccessServiceDIToken).getAccountPreference(A, "p")).toBe("bob");
        expect(changes).toHaveBeenCalledExactlyOnceWith({ id: "p", label: "Demo Cloud", extensionIds: [A] });
        await expect(h.getSession(A, "p", { silent: true })).resolves.toEqual(accountSession("bob"));
    });

    it("the current account again changes nothing", async () => {
        await twoAccounts();
        const changes = vi.fn();
        h.sink.onDidChangeSessions(changes);
        const { done } = await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, A, "p");
        await h.press("Enter");
        await done;
        expect(changes).not.toHaveBeenCalled();
    });

    it("Use a new account... signs in with the last used scopes and prefers the new account", async () => {
        const provider = await twoAccounts();
        provider.next = "carol";
        const { done } = await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, A, "p");
        await h.type("new");
        await h.press("Enter");
        await done;
        expect(provider.sessions.at(-1)).toEqual(accountSession("carol", ["read"]));
        expect(h.container.get(AuthenticationAccessServiceDIToken).getAccountPreference(A, "p")).toBe("carol");
    });

    it("Use a new account... takes the scopes of the extension's latest use among the accounts", async () => {
        const provider = await twoAccounts();
        provider.next = "carol";
        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
        h.container.get(AuthenticationUsageServiceDIToken).addAccountUsage("p", "bob", ["write"], A, "Ext A");
        vi.mocked(Date.now).mockRestore();
        const { done } = await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, A, "p");
        await h.type("new");
        await h.press("Enter");
        await done;
        expect(provider.sessions.at(-1)).toEqual(accountSession("carol", ["write"]));
    });

    it("a provider failing to list its accounts is skipped", async () => {
        h.registerProvider("p", "Demo Cloud", { sessions: [accountSession("alice")] });
        const failing = h.registerProvider("q", "Other Cloud", { sessions: [accountSession("carol")] });
        h.ui.onPrompt = () => 0;
        await h.getSession(A, "p", { createIfNone: true });
        await h.getSession(A, "q", { createIfNone: true });
        failing.failListing = "offline";
        const { done } = await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, A);
        expect(h.screen()).toContain("Manage 'Ext A' account preferences for Demo Cloud...");
        await h.press("Escape");
        await done;
    });

    it("a failed new sign-in is logged and changes nothing", async () => {
        const provider = await twoAccounts();
        provider.failSignIn = "sign-in failed";
        const logService = h.container.get(ILogServiceDIToken);
        const logger = logService.createLogger("extensions");
        const error = vi.spyOn(logger, "error");
        const createLogger = vi.spyOn(logService, "createLogger").mockReturnValue(logger);
        const { done } = await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, A, "p");
        await h.type("new");
        await h.press("Enter");
        await done;
        expect(error).toHaveBeenCalledWith("Error: sign-in failed");
        expect(createLogger).toHaveBeenCalledWith("extensions");
        expect(provider.sessions).toHaveLength(2);
        expect(h.container.get(AuthenticationAccessServiceDIToken).getAccountPreference(A, "p")).toBe("alice");
    });

    it("an extension trusted without a use of its own offers no new account", async () => {
        await twoAccounts();
        h.container
            .get(AuthenticationAccessServiceDIToken)
            .updateAllowedExtensions("p", "bob", [{ id: B, name: "Ext B", allowed: true }]);
        const { done } = await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, B, "p");
        expect(h.screen()).toContain("bob");
        expect(h.screen()).not.toContain("Use a new account...");
        await h.press("Escape");
        await done;
    });

    it("a single-account provider offers no new account", async () => {
        h.registerProvider("p", "Demo Cloud", { sessions: [accountSession("alice")] });
        h.ui.onPrompt = () => 0;
        await h.getSession(A, "p", { createIfNone: true });
        await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, A);
        expect(h.row("alice")).toContain("Current account");
        expect(h.screen()).not.toContain("Use a new account...");
    });

    it("two providers with access: the provider is picked by its label first", async () => {
        // Access to one account of a provider is enough.
        h.registerProvider("p", "Demo Cloud", {
            multi: true,
            sessions: [accountSession("alice"), accountSession("dave")],
        });
        h.registerProvider("q", "Other Cloud", { sessions: [accountSession("carol")] });
        h.ui.onPrompt = () => 0;
        h.ui.onPick = () => 0;
        await h.getSession(A, "p", { createIfNone: true });
        await h.getSession(A, "q", { createIfNone: true });
        const { done } = await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, A, 2);
        expect(h.screen()).toContain("Select an authentication provider to manage account preferences for");
        await h.press("ArrowDown", "Enter");
        expect(h.screen()).toContain("Manage 'Ext A' account preferences for Other Cloud...");
        expect(h.row("carol")).toContain("Current account");
        await h.press("Escape");
        await done;

        const again = await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, A);
        await h.press("Escape");
        await again.done;
        expect(h.screen()).not.toContain("account preferences for");
    });

    it("an extension that used no account: upstream's message; an unknown one is an error", async () => {
        h.registerProvider("p", "Demo Cloud", { sessions: [accountSession("alice")] });
        const { done } = await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, C);
        await done;
        expect(h.notifications.at(-1)).toEqual({
            severity: "info",
            message: "This extension has not used any accounts yet.",
            modal: true,
            items: [],
        });
        await expect(
            Promise.resolve(h.commands.execute(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, "pub.unknown")),
        ).rejects.toThrow("No extension with id pub.unknown");
    });

    it("a provider without accounts: upstream's message with Back, which starts over from the extensions", async () => {
        await twoAccounts();
        h.registerProvider("empty", "Empty Cloud");
        const { done } = await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID, A, "empty");
        expect(h.screen()).toContain("No accounts are currently used by this extension.");
        h.container.get(QuickInputServiceDIToken).backOpen();
        await h.press();
        expect(h.screen()).toContain("Select an extension to manage account preferences for");
        await h.press("Escape");
        await done;
    });

    it("Escape on the extension pick ends it", async () => {
        const { done } = await h.run(MANAGE_ACCOUNT_PREFERENCES_COMMAND_ID);
        await h.press("Escape");
        await expect(done).resolves.toBeUndefined();
        expect(h.notifications).toEqual([]);
    });
});
