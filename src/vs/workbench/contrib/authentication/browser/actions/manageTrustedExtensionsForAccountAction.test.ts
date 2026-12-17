import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    accountSession,
    createAccountsHarness,
    type IAccountsHarness,
    installedExtension,
} from "../../../../../../TestUtils/accountsHarness.ts";
import { AuthenticationAccessServiceDIToken } from "../../../../services/authentication/common/authenticationAccessService.ts";
import { AuthenticationRequestsServiceDIToken } from "../../../../services/authentication/common/authenticationRequestsService.ts";

import { MANAGE_TRUSTED_EXTENSIONS_COMMAND_ID } from "./manageAccountsAction.ts";

const A = "pub.a";
const B = "pub.b";
const C = "pub.c";
const HOUR = 60 * 60 * 1000;
const ALICE = { providerId: "p", accountLabel: "alice" };

describe("Accounts: Manage Trusted Extensions For Account — upstream's action on the frame", () => {
    let h: IAccountsHarness;

    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ["Date"], now: 10 * HOUR });
        h = await createAccountsHarness([
            installedExtension(A, "Ext A"),
            installedExtension(B, "Ext B"),
            installedExtension(C, "Ext C"),
        ]);
        h.ui.onPrompt = () => 0;
    });

    afterEach(() => {
        h.dispose();
        vi.useRealTimers();
    });

    function row(label: string): string {
        return (
            h
                .screen()
                .split("\n")
                .find((line) => line.includes(label)) ?? ""
        );
    }

    /** A used alice 2 hours ago, B now; C was refused; an uninstalled one was allowed. */
    async function threeExtensions(): Promise<void> {
        h.registerProvider("p", "Demo Cloud", { sessions: [accountSession("alice")] });
        await h.getSession(A, "p", { createIfNone: true });
        vi.setSystemTime(12 * HOUR);
        await h.getSession(B, "p", { createIfNone: true });
        h.container.get(AuthenticationAccessServiceDIToken).updateAllowedExtensions("p", "alice", [
            { id: C, name: "Ext C", allowed: false },
            { id: "pub.gone", name: "Gone", allowed: true },
        ]);
    }

    it("the extensions that asked, last used first, checked when allowed; an uninstalled one is not shown", async () => {
        await threeExtensions();
        await h.run(MANAGE_TRUSTED_EXTENSIONS_COMMAND_ID, ALICE);
        const screen = h.screen();
        expect(screen).toContain("Manage Trusted Extensions");
        expect(screen).toContain("Choose which extensions can access this account");
        expect(screen).not.toContain("Gone");
        expect(screen.indexOf("Ext B")).toBeLessThan(screen.indexOf("Ext A"));
        expect(screen.indexOf("Ext A")).toBeLessThan(screen.indexOf("Ext C"));
        expect(row("Ext B")).toContain("Last used this account now");
        expect(row("Ext A")).toContain("Last used this account 2 hrs ago");
        expect(row("Ext C")).toContain("Has not used this account");
        expect(row("Ext B")).toContain("[✓] Ext B");
        expect(row("Ext A")).toContain("[✓] Ext A");
        expect(row("Ext C")).toContain("[ ] Ext C");
    });

    it("unchecking takes the access away: silent getSession is undefined, a passive one leaves a request", async () => {
        await threeExtensions();
        const changes = vi.fn();
        h.sink.onDidChangeSessions(changes);
        const { done } = await h.run(MANAGE_TRUSTED_EXTENSIONS_COMMAND_ID, ALICE);
        // Ext B, Ext A, Ext C: uncheck A, check C.
        await h.press("ArrowDown", "ArrowDown", " ", "ArrowDown", " ");
        expect(row("Ext A")).toContain("[ ] Ext A");
        expect(row("Ext C")).toContain("[✓] Ext C");
        await h.press("Enter");
        await done;
        const access = h.container.get(AuthenticationAccessServiceDIToken);
        expect([A, B, C].map((id) => access.isAccessAllowed("p", "alice", id))).toEqual([false, true, true]);
        expect(changes).toHaveBeenCalledWith({ id: "p", label: "Demo Cloud" });

        await expect(h.getSession(A, "p", { silent: true })).resolves.toBeUndefined();
        await expect(h.getSession(A, "p")).resolves.toBeUndefined();
        expect(h.container.get(AuthenticationRequestsServiceDIToken).requests.map((r) => r.label)).toEqual([
            "Grant access to Demo Cloud for Ext A... (1)",
        ]);
        await expect(h.getSession(C, "p", { silent: true })).resolves.toEqual(accountSession("alice"));
    });

    it("Escape changes nothing", async () => {
        await threeExtensions();
        const { done } = await h.run(MANAGE_TRUSTED_EXTENSIONS_COMMAND_ID, ALICE);
        await h.press(" ", "Escape");
        await done;
        expect(h.container.get(AuthenticationAccessServiceDIToken).isAccessAllowed("p", "alice", B)).toBe(true);
    });

    it("without arguments the account is picked first, the provider's label beside it", async () => {
        await threeExtensions();
        h.registerProvider("q", "Other Cloud", { sessions: [accountSession("carol")] });
        const { done } = await h.run(MANAGE_TRUSTED_EXTENSIONS_COMMAND_ID);
        expect(h.screen()).toContain("Pick an account to manage trusted extensions for");
        expect(row("carol")).toContain("Other Cloud");
        await h.type("demo");
        expect(h.screen()).not.toContain("carol");
        await h.press("Enter");
        expect(h.screen()).toContain("Choose which extensions can access this account");
        await h.press("Escape");
        await done;

        const again = await h.run(MANAGE_TRUSTED_EXTENSIONS_COMMAND_ID);
        await h.press("Escape");
        await again.done;
        expect(h.screen()).not.toContain("Pick an account");
    });

    it("an account no installed extension asked for: upstream's message", async () => {
        h.registerProvider("p", "Demo Cloud", { sessions: [accountSession("alice")] });
        h.container
            .get(AuthenticationAccessServiceDIToken)
            .updateAllowedExtensions("p", "alice", [{ id: "pub.gone", name: "Gone", allowed: true }]);
        const { done } = await h.run(MANAGE_TRUSTED_EXTENSIONS_COMMAND_ID, ALICE);
        await done;
        expect(h.notifications.at(-1)).toEqual({
            severity: "info",
            message: "This account has not been used by any extensions.",
            modal: true,
            items: [],
        });
    });
});
