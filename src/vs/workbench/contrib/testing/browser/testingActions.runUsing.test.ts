import type { MenuItemEntry } from "@tuidom/elements/menu/popupMenuElement";
import { describe, expect, it, vi } from "vitest";

import { createQuickPickApp } from "../../../../../TestUtils/quickPickApp.ts";
import { add, setupExplorer, testProfile, wireItem } from "../../../../../TestUtils/testingExplorerHarness.ts";
import { testId } from "../../../../../TestUtils/testTree.ts";
import { flushMicrotasks } from "../../../../../TestUtils/timing.ts";
import {
    type IWireTestRunProfile,
    TestItemExpandState,
    TestRunProfileBitset,
    type TestRunProfileGroup,
} from "../../../api/common/testingWireTypes.ts";

// Execute Using Profile...: the row's menu entry, the picker on the frame, the run request of the picked profile.

const { NotExpandable, Expanded } = TestItemExpandState;
const { Run, Debug, Coverage } = TestRunProfileBitset;
const TITLE = "Execute Using Profile...";
const PLACEHOLDER = "Pick a test profile to use";
const SLOW_TAG = "vitest\0slow";

function profile(
    group: TestRunProfileGroup,
    profileId: number,
    label: string,
    overrides: Partial<IWireTestRunProfile> = {},
): IWireTestRunProfile {
    return testProfile(group, { profileId, label, isDefault: false, ...overrides });
}

const RUN = profile(Run, 1, "Run", { isDefault: true });
const RUN_SLOW = profile(Run, 2, "Run (slow)");
const DEBUG = profile(Debug, 3, "Debug", { isDefault: true });

/** `vitest` → `suite` → `a`, `b` (`b` tagged `slow`), expanded. */
async function setup(profiles: readonly IWireTestRunProfile[]) {
    const picker = createQuickPickApp();
    const explorer = setupExplorer({ quickInput: picker.quickInput });
    explorer.registerController("vitest", "Vitest");
    for (const each of profiles) explorer.profiles.addProfile(each);
    explorer.tests.publishDiff([
        add(wireItem(["vitest"], "Vitest"), Expanded),
        add(wireItem(["vitest", "suite"]), Expanded),
        add(wireItem(["vitest", "suite", "a"]), NotExpandable),
        add(wireItem(["vitest", "suite", "b"], "b", { tags: [SLOW_TAG] }), NotExpandable),
    ]);
    await explorer.waitFrame((text) => text.includes("suite"));
    const { x, y } = explorer.row("suite");
    explorer.click(x, y);
    explorer.sendKey("ArrowRight");
    await explorer.waitFrame((text) => text.includes(" a") && text.includes(" b"));
    /** Right-clicks the row, the entries of its menu. */
    const menu = (label: string) => {
        const row = explorer.row(label);
        explorer.click(row.x, row.y, "right");
        return explorer.views.shown.at(-1)?.getEntries?.() ?? [];
    };
    const labels = (label: string): string[] =>
        menu(label).map((entry) => (entry.type === "separator" ? "-" : entry.label));
    /** Picks the entry in the row's menu; the picker is open. */
    const choose = async (label: string): Promise<void> => {
        const entry = menu(label).find((each) => each.type !== "separator" && each.label === TITLE);
        expect(entry).toBeDefined();
        (entry as MenuItemEntry).onSelect?.();
        await flushMicrotasks();
    };
    /** The profile and the tests of each run the core asked for. */
    const asked = () =>
        explorer.runs.map(({ requests }) => requests.map(({ profileId, testIds }) => ({ profileId, testIds })));
    return { ...explorer, ...picker, labels, choose, asked };
}

describe("Execute Using Profile...", () => {
    it("[api:TestController.createRunProfile] is in the row's menu, under a separator, only when a group has several profiles", async () => {
        const s = await setup([RUN, DEBUG]);
        expect(s.labels("a")).toEqual(["Run Test", "Debug Test"]);
        s.profiles.addProfile(RUN_SLOW);
        expect(s.labels("a")).toEqual(["Run Test", "Debug Test", "-", TITLE]);
        expect(s.views.menuRegistry.isInCommandPalette("testing.runUsing")).toBe(false);
        s.profiles.removeProfile("vitest", RUN_SLOW.profileId);
        expect(s.labels("a")).toEqual(["Run Test", "Debug Test"]);
    });

    it("[api:TestRunProfile.label] the picker lists the labels by group, the default first; the pick runs the test with it", async () => {
        const s = await setup([RUN_SLOW, DEBUG, RUN]);
        await s.choose("a");
        expect(s.rows()).toEqual([PLACEHOLDER, "Run Run", "Run (slow)", "Debug Debug"]);
        expect(s.runs).toHaveLength(0);

        await s.press("ArrowDown");
        await s.press("Enter");
        expect(s.rows()).toEqual([]);
        await vi.waitFor(() => {
            expect(s.asked()).toEqual([[{ profileId: 2, testIds: [testId("vitest", "suite", "a")] }]]);
        });
        // As any run of the UI: Save All before it, the results' group.
        expect(s.saves).toHaveLength(1);
        expect(s.results.results[0].request.group).toBe(Run);
    });

    it("[api:TestRunRequest.profile] a suite runs whole; a Debug profile runs as a debug run", async () => {
        const s = await setup([RUN, RUN_SLOW, DEBUG]);
        await s.choose("suite");
        await s.press("ArrowDown");
        await s.press("ArrowDown");
        await s.press("Enter");
        await vi.waitFor(() => {
            expect(s.asked()).toEqual([[{ profileId: 3, testIds: [testId("vitest", "suite")] }]]);
        });
        expect(s.results.results[0].request.group).toBe(Debug);
    });

    it("a tagged profile is for the tests with its tag, Coverage and other controllers' profiles are not offered", async () => {
        const s = await setup([
            RUN,
            profile(Run, 2, "Run (slow)", { tag: SLOW_TAG }),
            profile(Coverage, 4, "Cover"),
            profile(Coverage, 5, "Cover more"),
            profile(Run, 6, "Other", { controllerId: "other" }),
        ]);
        expect(s.labels("a")).toEqual(["Run Test"]);
        await s.choose("b");
        expect(s.rows()).toEqual([PLACEHOLDER, "Run Run", "Run (slow)"]);
    });

    it("typing hides no profile, as upstream's alwaysShow", async () => {
        const s = await setup([RUN, RUN_SLOW]);
        await s.choose("a");
        await s.press("z");
        expect(s.rows()).toEqual(["z", "Run", "Run (slow)"]);
    });

    it("Escape, and a profile gone while the picker is open, run nothing", async () => {
        const s = await setup([RUN, RUN_SLOW]);
        await s.choose("a");
        await s.press("Escape");
        expect(s.rows()).toEqual([]);

        await s.choose("a");
        s.profiles.removeProfile("vitest", RUN.profileId);
        await s.press("Enter");
        expect(s.results.results).toHaveLength(0);
        expect(s.saves).toHaveLength(0);
        expect(s.toasts).toEqual([]);
    });

    it("from a key it asks for the focused test; for a gone test it does not ask", async () => {
        const s = await setup([RUN, RUN_SLOW]);
        await s.views.commands.execute("testing.runUsing", { $testId: testId("vitest", "gone") });
        expect(s.rows()).toEqual([]);
        const { x, y } = s.row("b");
        s.click(x, y);
        void s.views.commands.execute("testing.runUsing");
        await s.press("Enter");
        await vi.waitFor(() => {
            expect(s.asked()).toEqual([[{ profileId: 1, testIds: [testId("vitest", "suite", "b")] }]]);
        });
    });
});
