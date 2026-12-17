import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { quickPickByTitle } from "../../../../../TestUtils/domQueries.ts";
import { simulateClick } from "../../../../../TestUtils/simulateClick.ts";
import { flushMicrotasks } from "../../../../../TestUtils/timing.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { NERD_FONT_SETTING, StaticProductIconService } from "../../../../platform/theme/common/productIconService.ts";
import { QuickInputServiceDIToken } from "../../../browser/parts/quickinput/quickInputService.ts";
import {
    AuthenticationRequestsService,
    AuthenticationRequestsServiceDIToken,
} from "../../../services/authentication/common/authenticationRequestsService.ts";
import { StatusBarServiceDIToken } from "../../../services/statusbar/common/statusBarService.ts";

import {
    ACCOUNTS_STATUS_ID,
    AccountsStatusBarContribution,
    AccountsStatusBarContributionDIToken,
} from "./accountsStatusBarContribution.ts";

const NERD_ACCOUNT = "\ueb99";

describe("AccountsStatusBarContribution — the Accounts entry on the frame", () => {
    let h: IAppHarness;
    let requests: AuthenticationRequestsService;

    beforeEach(async () => {
        h = createAppTestHarness({ size: new Size(100, 24) });
        await h.workbench.activate();
        await h.container.get(IConfigurationServiceDIToken).updateValue(NERD_FONT_SETTING, "on");
        requests = h.container.get(AuthenticationRequestsServiceDIToken);
    });

    afterEach(() => {
        h.dispose();
    });

    function statusRow(): string {
        h.testApp.render();
        const lines = h.testApp.backend.screenToString().split("\n");
        return lines[lines.length - 1] ?? "";
    }

    function clickOnRow(x: number): void {
        simulateClick(h.testApp, x, h.testApp.backend.screenToString().split("\n").length - 1);
        h.testApp.render();
    }

    it("no requests, no entry; each request counts, the last one taken away takes the entry away", () => {
        expect(statusRow()).not.toContain(NERD_ACCOUNT);

        const signIn = requests.add({ group: "2_signInRequests", label: "Sign in with P to use A (1)", run: vi.fn() });
        expect(statusRow()).toMatch(new RegExp(`${NERD_ACCOUNT} 1 *$`, "u"));
        const access = requests.add({
            group: "3_accessRequests",
            label: "Grant access to P for B... (1)",
            run: vi.fn(),
        });
        expect(statusRow()).toContain(`${NERD_ACCOUNT} 2`);

        const entry = h.container
            .get(StatusBarServiceDIToken)
            .entries()
            .find((e) => e.id === ACCOUNTS_STATUS_ID);
        expect(entry).toMatchObject({ name: "Accounts", tooltip: "Sign in requested", alignment: "right" });

        signIn.dispose();
        expect(statusRow()).toContain(`${NERD_ACCOUNT} 1`);
        access.dispose();
        expect(statusRow()).not.toContain(NERD_ACCOUNT);
    });

    it("a click lists the sign-in requests before the access requests; Enter runs the chosen one", async () => {
        const runs: string[] = [];
        requests.add({
            group: "3_accessRequests",
            label: "Grant access to P for A... (1)",
            run: () => {
                runs.push("access");
                return Promise.resolve();
            },
        });
        requests.add({
            group: "2_signInRequests",
            label: "Sign in with P to use B (1)",
            run: () => {
                runs.push("sign-in");
                return Promise.resolve();
            },
        });
        clickOnRow(statusRow().indexOf(NERD_ACCOUNT));

        expect(quickPickByTitle(h.testApp, "Accounts").title).toBe("Accounts");
        const screen = h.testApp.backend.screenToString();
        expect(screen.indexOf("Sign in with P to use B (1)")).toBeGreaterThan(-1);
        expect(screen.indexOf("Sign in with P to use B (1)")).toBeLessThan(
            screen.indexOf("Grant access to P for A... (1)"),
        );

        h.testApp.sendKey("ArrowDown");
        h.testApp.sendKey("Enter");
        await flushMicrotasks();
        expect(runs).toEqual(["access"]);
    });

    it("Escape closes the list and runs nothing", async () => {
        const run = vi.fn(() => Promise.resolve());
        requests.add({ group: "2_signInRequests", label: "Sign in with P to use A (1)", run });
        clickOnRow(statusRow().indexOf(NERD_ACCOUNT));
        expect(h.testApp.backend.screenToString()).toContain("Sign in with P to use A (1)");

        h.testApp.sendKey("Escape");
        await flushMicrotasks();
        h.testApp.render();
        expect(h.testApp.backend.screenToString()).not.toContain("Sign in with P to use A (1)");
        expect(run).not.toHaveBeenCalled();
        expect(statusRow()).toContain(`${NERD_ACCOUNT} 1`);
    });

    it("a request made before the contribution starts shows at once", () => {
        const early = new AuthenticationRequestsService();
        early.add({ group: "2_signInRequests", label: "Sign in with P to use A (1)", run: vi.fn() });
        const statusBar = h.container.get(StatusBarServiceDIToken);
        const contribution = new AccountsStatusBarContribution(
            statusBar,
            early,
            h.container.get(QuickInputServiceDIToken),
            new StaticProductIconService(true),
        );
        expect(statusBar.entries().find((e) => e.id === ACCOUNTS_STATUS_ID)?.text).toBe(`${NERD_ACCOUNT} 1`);
        contribution.dispose();
    });

    it("the glyph follows the Nerd Font setting", async () => {
        requests.add({ group: "2_signInRequests", label: "Sign in with P to use A (1)", run: vi.fn() });
        await h.container.get(IConfigurationServiceDIToken).updateValue(NERD_FONT_SETTING, "off");
        expect(statusRow()).toMatch(/☺ 1 *$/u);
        await h.container.get(IConfigurationServiceDIToken).updateValue(NERD_FONT_SETTING, "on");
        expect(statusRow()).toMatch(new RegExp(`${NERD_ACCOUNT} 1 *$`, "u"));
    });

    it("disposing the contribution takes the entry away", () => {
        requests.add({ group: "2_signInRequests", label: "Sign in with P to use A (1)", run: vi.fn() });
        expect(statusRow()).toContain(`${NERD_ACCOUNT} 1`);
        h.container.get(AccountsStatusBarContributionDIToken).dispose();
        expect(statusRow()).not.toContain(NERD_ACCOUNT);
    });

    it("a narrow terminal keeps the status bar one row with the entry", async () => {
        h.dispose();
        h = createAppTestHarness({ size: new Size(30, 12) });
        await h.workbench.activate();
        await h.container.get(IConfigurationServiceDIToken).updateValue(NERD_FONT_SETTING, "on");
        h.container
            .get(AuthenticationRequestsServiceDIToken)
            .add({ group: "2_signInRequests", label: "Sign in with P to use A (1)", run: vi.fn() });
        const lines = (h.testApp.render(), h.testApp.backend.screenToString().split("\n"));
        expect(lines).toHaveLength(12);
        expect(lines[11]).toContain(`${NERD_ACCOUNT} 1`);
    });
});
