import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    accountSession,
    createAccountsHarness,
    type IAccountsHarness,
    installedExtension,
} from "../../../../../../TestUtils/accountsHarness.ts";
import { AuthenticationAccessServiceDIToken } from "../../../../services/authentication/common/authenticationAccessService.ts";
import { AuthenticationUsageServiceDIToken } from "../../../../services/authentication/common/authenticationUsageService.ts";

import { SIGN_OUT_OF_ACCOUNT_COMMAND_ID } from "./manageAccountsAction.ts";

const A = "pub.a";
const B = "pub.b";

describe("_signOutOfAccount — upstream's SignOutOfAccountAction", () => {
    let h: IAccountsHarness;

    beforeEach(async () => {
        h = await createAccountsHarness([installedExtension(A, "Ext A"), installedExtension(B, "Ext B")]);
        h.ui.onPrompt = () => 0;
    });

    afterEach(() => {
        h.dispose();
    });

    it("names the extensions that used the account; Sign Out removes its every session and forgets the account", async () => {
        const provider = h.registerProvider("p", "Demo Cloud", {
            sessions: [accountSession("alice"), accountSession("alice", ["write"])],
        });
        h.registerProvider("q", "Other Cloud", { sessions: [accountSession("alice")] });
        await h.getSession(A, "p", { createIfNone: true });
        await h.getSession(B, "p", { createIfNone: true });
        await h.getSession(A, "q", { createIfNone: true });
        // Another account of the provider stays signed in.
        provider.sessions.push(accountSession("bob"));
        const changes = vi.fn();
        h.sink.onDidChangeSessions(changes);

        const { done } = await h.run(SIGN_OUT_OF_ACCOUNT_COMMAND_ID, { providerId: "p", accountLabel: "alice" });
        expect(h.notifications.at(-1)).toEqual({
            severity: "info",
            message: "The account 'alice' has been used by: \n\nExt A\nExt B\n\n Sign out from these extensions?",
            modal: true,
            items: ["Sign Out", "Cancel"],
            closeAffordance: 1,
        });
        expect(h.screen()).toContain("[ Sign Out ]");
        await h.press("Enter");
        await done;

        expect(provider.removeSession.mock.calls).toEqual([["alice-read"], ["alice-write"]]);
        expect(provider.sessions).toEqual([accountSession("bob")]);
        provider.sessions.length = 0;
        // Every extension hears the provider's `removed`, then the forgotten access.
        expect(changes).toHaveBeenCalledWith({ id: "p", label: "Demo Cloud" });
        expect(h.container.get(AuthenticationUsageServiceDIToken).readAccountUsages("p", "alice")).toEqual([]);
        expect(h.container.get(AuthenticationAccessServiceDIToken).readAllowedExtensions("p", "alice")).toEqual([]);
        // Another provider's account of the same name is untouched.
        expect(h.container.get(AuthenticationAccessServiceDIToken).isAccessAllowed("q", "alice", A)).toBe(true);
        await expect(h.getSession(A, "p", { silent: true })).resolves.toBeUndefined();

        // Signing in again asks for consent again.
        provider.next = "alice";
        h.ui.prompts.length = 0;
        await expect(h.getSession(A, "p", { createIfNone: true })).resolves.toEqual(accountSession("alice"));
        expect(h.ui.prompts.map((prompt) => prompt.message)).toEqual([
            "The extension 'Ext A' wants to sign in using Demo Cloud.",
        ]);
    });

    it("an account nobody used: the short question; Escape cancels and removes nothing", async () => {
        const provider = h.registerProvider("p", "Demo Cloud", { sessions: [accountSession("alice")] });
        const { done } = await h.run(SIGN_OUT_OF_ACCOUNT_COMMAND_ID, { providerId: "p", accountLabel: "alice" });
        expect(h.notifications.at(-1)?.message).toBe("Sign out of 'alice'?");
        expect(h.screen()).toContain("Sign out of 'alice'?");
        await h.press("Escape");
        await done;
        expect(provider.removeSession).not.toHaveBeenCalled();
        expect(h.screen()).not.toContain("Sign out of 'alice'?");
    });

    it("a provider failing the removal: an error notification, the account's access stays", async () => {
        const provider = h.registerProvider("p", "Demo Cloud", { sessions: [accountSession("alice")] });
        await h.getSession(A, "p", { createIfNone: true });
        provider.failRemoval = new Error("revoke failed");
        const { done } = await h.run(SIGN_OUT_OF_ACCOUNT_COMMAND_ID, { providerId: "p", accountLabel: "alice" });
        await h.press("Enter");
        await expect(done).resolves.toBeUndefined();
        expect(h.notifications.at(-1)).toEqual({
            severity: "error",
            message: "revoke failed",
            modal: false,
            items: [],
        });
        expect(h.container.get(AuthenticationAccessServiceDIToken).isAccessAllowed("p", "alice", A)).toBe(true);
        expect(h.container.get(AuthenticationUsageServiceDIToken).readAccountUsages("p", "alice")).toHaveLength(1);

        // A rejection that is not an Error is shown as it is.
        provider.failRemoval = "offline";
        const again = await h.run(SIGN_OUT_OF_ACCOUNT_COMMAND_ID, { providerId: "p", accountLabel: "alice" });
        await h.press("Enter");
        await again.done;
        expect(h.notifications.at(-1)?.message).toBe("offline");
    });

    it("without a provider and an account label: upstream's error", async () => {
        const expected = "Invalid arguments. Expected: { providerId: string; accountLabel: string }";
        for (const args of [
            undefined,
            { providerId: "p" },
            { providerId: "", accountLabel: "a" },
            { providerId: "p", accountLabel: "" },
            { accountLabel: "a" },
        ]) {
            await expect(Promise.resolve(h.commands.execute(SIGN_OUT_OF_ACCOUNT_COMMAND_ID, args))).rejects.toThrow(
                expected,
            );
        }
        await expect(
            Promise.resolve(h.commands.execute(SIGN_OUT_OF_ACCOUNT_COMMAND_ID, { providerId: "p", accountLabel: 1 })),
        ).rejects.toThrow(expected);
    });
});
