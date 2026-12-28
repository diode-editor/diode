import { describe, expect, it, vi } from "vitest";

import { add, setupExplorer, THEME, wireItem } from "../../../../../TestUtils/testingExplorerHarness.ts";
import { testId } from "../../../../../TestUtils/testTree.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import {
    type IWireTestItem,
    TestItemExpandState,
    TestResultState,
    TestRunProfileBitset,
} from "../../../api/common/testingWireTypes.ts";
import type { LiveTestResult } from "../common/testResult.ts";

import { SUMMARY_RENDER_INTERVAL } from "./testingExplorerView.ts";

// The computed states, sortings, the summary and following, each where the tree's order or shape tells them apart.

const { NotExpandable, Expandable, Expanded } = TestItemExpandState;
const { Running, Passed, Failed, Errored } = TestResultState;

const A_URI = "file:///w/a.test.ts";
const B_URI = "file:///w/b.test.ts";

function at(path: string[], uri: string | undefined, line: number | undefined): IWireTestItem {
    return wireItem(path, path[path.length - 1], {
        uri,
        range: line === undefined ? null : createRange(line, 0, line, 1),
    });
}

/** A live result the test drives by hand: one task, chains added as states are set. */
function liveResult(explorer: ReturnType<typeof setupExplorer>): {
    result: LiveTestResult;
    state: (path: string[], value: TestResultState, duration?: number) => void;
} {
    const result = explorer.results.createLiveResult({ targets: [], group: TestRunProfileBitset.Run });
    result.addTask({ id: "t", name: "t", ctrlId: path0(explorer) });
    return {
        result,
        state: (path, value, duration) => {
            result.addTestChainToRun(
                path[0],
                path.map((_, i) => wireItem(path.slice(0, i + 1))),
            );
            result.updateState(testId(...path), "t", value, duration);
        },
    };
}

function path0(explorer: ReturnType<typeof setupExplorer>): string {
    return explorer.tests.rootItems[0]?.controllerId ?? "c";
}

/** The labels of the rows matching `names`, top to bottom. */
function order(explorer: ReturnType<typeof setupExplorer>, names: readonly string[]): string[] {
    return explorer
        .lines()
        .map((line) => names.find((name) => line.includes(` ${name} `) || line.endsWith(` ${name}`)))
        .filter((name): name is string => name !== undefined);
}

describe("Test Explorer — sortings tell their keys apart", () => {
    /** Inserted against every order: lines, labels and states disagree. */
    async function sorted() {
        const explorer = setupExplorer({ height: 16 });
        explorer.registerController("c");
        explorer.tests.publishDiff([
            add(wireItem(["c"]), Expanded),
            add(at(["c", "zz line1"], A_URI, 1), NotExpandable),
            add(at(["c", "yy line3"], A_URI, 3), NotExpandable),
            add(at(["c", "xx line2"], A_URI, 2), NotExpandable),
            add(at(["c", "bb other file"], B_URI, 0), NotExpandable),
            add(at(["c", "aa no range"], A_URI, undefined), NotExpandable),
        ]);
        await explorer.waitFrame((text) => text.includes("aa no range"));
        return explorer;
    }
    const NAMES = ["zz line1", "xx line2", "yy line3", "bb other file", "aa no range"];

    it("by location: the same file by line, otherwise by label", async () => {
        const explorer = await sorted();
        // Lines within a.test.ts; across files and without a range — labels.
        expect(order(explorer, NAMES)).toEqual(["aa no range", "bb other file", "zz line1", "xx line2", "yy line3"]);
    });

    it("by status and by duration: equal keys fall back to the location", async () => {
        const explorer = await sorted();
        const run = liveResult(explorer);
        run.state(["c", "yy line3"], Failed, 5);
        run.state(["c", "xx line2"], Passed, 5);
        run.state(["c", "zz line1"], Passed, 1);
        run.result.markComplete();
        void explorer.views.commands.execute("testing.sortByStatus");
        await vi.waitFor(() => {
            expect(order(explorer, NAMES)).toEqual([
                "yy line3",
                "zz line1",
                "xx line2",
                "aa no range",
                "bb other file",
            ]);
        });
        void explorer.views.commands.execute("testing.sortByDuration");
        await vi.waitFor(() => {
            expect(order(explorer, NAMES)).toEqual([
                "xx line2",
                "yy line3",
                "zz line1",
                "aa no range",
                "bb other file",
            ]);
        });
    });
});

describe("Test Explorer — computed states", () => {
    it("a test whose children the tree has not loaded shows its result's computed state", async () => {
        const explorer = setupExplorer();
        explorer.registerController("c");
        explorer.tests.publishDiff([
            add(wireItem(["c"]), Expanded),
            add(wireItem(["c", "file"]), Expandable),
            add(wireItem(["c", "other"]), NotExpandable),
        ]);
        const run = liveResult(explorer);
        run.state(["c", "file", "hidden"], Failed);
        run.result.markComplete();
        await explorer.waitFrame((text) => text.includes("✗ file"));
    });

    it("a suite's own state counts with its children's", async () => {
        const explorer = setupExplorer();
        explorer.registerController("c");
        explorer.tests.publishDiff([
            add(wireItem(["c"]), Expanded),
            add(wireItem(["c", "suite"]), Expanded),
            add(wireItem(["c", "suite", "t"]), NotExpandable),
            add(wireItem(["c", "x"]), NotExpandable),
        ]);
        const run = liveResult(explorer);
        run.state(["c", "suite", "t"], Passed);
        run.state(["c", "suite"], Errored);
        run.result.markComplete();
        await explorer.waitFrame((text) => text.includes("⊙ suite"));
        const { x, y } = explorer.row("suite");
        explorer.click(x, y);
        await explorer.waitFrame((text) => text.includes("✓ t"));
    });
});

describe("Test Explorer — the summary in detail", () => {
    it("two live runs count together; their spinner has the default color after a failed run; no rerun meanwhile", async () => {
        let clock = 0;
        const explorer = setupExplorer({ now: () => clock });
        explorer.registerController("c");
        explorer.tests.publishDiff([add(wireItem(["c"]), Expanded), add(wireItem(["c", "a"]), NotExpandable)]);
        const done = liveResult(explorer);
        done.state(["c", "a"], Failed);
        clock = 10;
        done.result.markComplete();
        await explorer.waitFrame((text) => text.includes("✗ 0/1"));
        const red = THEME.getColor("testing.iconFailed");
        const first = liveResult(explorer);
        const second = liveResult(explorer);
        first.state(["c", "a"], Passed);
        second.state(["c", "b"], Running);
        clock = 30;
        await explorer.waitFrame((text) => text.includes(" 1/2 20ms"));
        const line = explorer.lines()[3];
        expect(line.trimEnd()).toMatch(/1\/2 20ms$/);
        expect(explorer.fgAt(1, 3)).not.toBe(red);
    });
});

describe("Test Explorer — following and revealing in detail", () => {
    it("the cursor stays on the test that started, not on its ancestors whose computed state changes after it", async () => {
        const explorer = setupExplorer({ settings: { "testing.followRunningTest": true } });
        explorer.registerController("c");
        explorer.registerController("empty");
        explorer.tests.publishDiff([
            add(wireItem(["c"]), Expanded),
            add(wireItem(["c", "suite"]), Expanded),
            add(wireItem(["c", "suite", "t"]), NotExpandable),
            // A second controller without tests is no root of the tree.
            add(wireItem(["empty"]), NotExpandable),
        ]);
        await explorer.waitFrame((text) => text.includes(" suite"));
        const { x, y } = explorer.row("suite");
        explorer.click(x, y);
        await explorer.waitFrame((text) => /○ t\s*$/m.test(text));
        const run = liveResult(explorer);
        run.state(["c", "suite", "t"], Running);
        await vi.waitFor(() => {
            expect(explorer.component.focusedTestId).toBe(testId("c", "suite", "t"));
        });
    });

    it("after a run only the failed test's file expands; a passing file stays collapsed", async () => {
        const explorer = setupExplorer();
        explorer.registerController("c");
        explorer.tests.publishDiff([
            add(wireItem(["c"]), Expanded),
            add(wireItem(["c", "good"]), Expanded),
            add(wireItem(["c", "good", "ok"]), NotExpandable),
            add(wireItem(["c", "bad"]), Expanded),
            add(wireItem(["c", "bad", "broken"]), NotExpandable),
        ]);
        await explorer.waitFrame((text) => text.includes(" bad"));
        const run = liveResult(explorer);
        run.state(["c", "good", "ok"], Passed);
        run.state(["c", "bad", "broken"], Failed);
        run.result.markComplete();
        await explorer.waitFrame((text) => text.includes("✗ broken"));
        expect(explorer.frame()).not.toContain(" ok");
    });
});

describe("Test Explorer — outdated results", () => {
    const GREEN = THEME.getColor("testing.iconPassed");
    const DIM_GREEN = THEME.getColor("testing.iconPassed.retired");
    const RED = THEME.getColor("testing.iconFailed");

    /** `suite` (`t` passed) and `x` (failed) after a run, the suite expanded. */
    async function ran(options: Parameters<typeof setupExplorer>[0] = {}) {
        const explorer = setupExplorer(options);
        explorer.registerController("c");
        explorer.tests.publishDiff([
            add(wireItem(["c"]), Expanded),
            add(wireItem(["c", "suite"]), Expanded),
            add(wireItem(["c", "suite", "t"]), NotExpandable),
            add(wireItem(["c", "x"]), NotExpandable),
        ]);
        await explorer.waitFrame((text) => text.includes(" suite"));
        const { x, y } = explorer.row("suite");
        explorer.click(x, y);
        await explorer.waitFrame((text) => /○ t\s*$/m.test(text));
        const run = liveResult(explorer);
        run.state(["c", "suite", "t"], Passed, 20);
        run.state(["c", "x"], Failed);
        run.result.markComplete();
        await explorer.waitFrame((text) => text.includes("✓ t") && text.includes("✗ x"));
        /** The color of a row's icon. */
        const iconFg = (label: string): number => {
            const row = explorer.row(label);
            return explorer.fgAt(row.x - 2, row.y);
        };
        return { explorer, iconFg };
    }

    it("[api:TestController.invalidateTestResults] the test's icon with its children's dims, the state and the duration stay; a new run lights it again", async () => {
        const { explorer, iconFg } = await ran();
        expect([iconFg("suite"), iconFg("t"), iconFg("x")]).toEqual([GREEN, GREEN, RED]);
        expect(DIM_GREEN).not.toBe(GREEN);

        explorer.adapter.markTestRetired([testId("c", "suite")]);
        await vi.waitFor(() => {
            expect([iconFg("suite"), iconFg("t"), iconFg("x")]).toEqual([DIM_GREEN, DIM_GREEN, RED]);
        });
        expect(explorer.frame()).toMatch(/✓ t\s+20ms/);

        const again = liveResult(explorer);
        again.state(["c", "suite", "t"], Passed);
        again.result.markComplete();
        await vi.waitFor(() => {
            expect([iconFg("suite"), iconFg("t")]).toEqual([GREEN, GREEN]);
        });
    });

    it("[api:TestController.invalidateTestResults] the summary's icon dims with one outdated test of the latest run", async () => {
        const { explorer } = await ran();
        // The redraw the finished run has left on the summary's clock is over.
        await settle(SUMMARY_RENDER_INTERVAL);
        expect(explorer.fgAt(1, 3)).toBe(RED);
        explorer.adapter.markTestRetired([testId("c", "suite", "t")]);
        await vi.waitFor(() => {
            expect(explorer.fgAt(1, 3)).toBe(THEME.getColor("testing.iconFailed.retired"));
        });
    });

    it("results outdated during a run do not redraw its summary before its own clock", async () => {
        let clock = 0;
        const { explorer } = await ran({ now: () => clock });
        const run = liveResult(explorer);
        run.state(["c", "suite", "t"], Running);
        await explorer.waitFrame((text) => text.includes("0/1"));
        await settle(SUMMARY_RENDER_INTERVAL / 4);
        const before = explorer.lines()[3];
        clock = 5000;
        vi.useFakeTimers();
        try {
            explorer.adapter.markTestRetired(["c"]);
            // Past the rows' refresh, short of the summary's clock (its timer is a real one here).
            await vi.advanceTimersByTimeAsync(100);
            expect(explorer.lines()[3]).toBe(before);
        } finally {
            vi.useRealTimers();
        }
    });

    it("[api:TestController.invalidateTestResults] testResultOutdated is the row's in testing/item/context", async () => {
        const item = (when: string, title: string) => ({ menuId: MenuId.TestItem, command: title, title, when });
        const { explorer } = await ran({
            menus: [item("testResultOutdated", "Outdated Only"), item("!testResultOutdated", "Fresh Only")],
        });
        explorer.adapter.markTestRetired([testId("c", "suite")]);
        const labels = (label: string): string[] => {
            const { x, y } = explorer.row(label);
            explorer.click(x, y, "right");
            const entries = explorer.views.shown.at(-1)?.getEntries?.() ?? [];
            return entries.flatMap((entry) => (entry.type === "separator" ? [] : [entry.label]));
        };
        await vi.waitFor(() => {
            expect(labels("t")).toContain("Outdated Only");
        });
        expect(labels("t")).not.toContain("Fresh Only");
        expect(labels("x")).toContain("Fresh Only");
        expect(labels("x")).not.toContain("Outdated Only");
    });
});
