import { describe, expect, it } from "vitest";

import { createQuickPickApp } from "../../../../../TestUtils/quickPickApp.ts";
import { add, setupExplorer, testProfile, wireItem } from "../../../../../TestUtils/testingExplorerHarness.ts";
import { createTestingPaletteApp } from "../../../../../TestUtils/testingPaletteApp.ts";
import { flushMicrotasks } from "../../../../../TestUtils/timing.ts";
import { TestRunProfileBitset } from "../../../api/common/testingWireTypes.ts";

import { selectDefaultTestProfilesAction } from "./testingActions.ts";

const { Run, Debug, Coverage } = TestRunProfileBitset;
const TITLE = "Test: Select Default Profile";
// A multi-select picker: the query row ends with the OK button.
const QUERY_ROW = "Pick a test profile to use [ OK ]";

const UNIT = testProfile(Run, { profileId: 1, label: "Unit" });
const SLOW = testProfile(Run, { profileId: 2, label: "Slow", isDefault: false });
const NODE = testProfile(Debug, { profileId: 3, label: "Node" });
const ATTACH = testProfile(Debug, { profileId: 4, label: "Attach", isDefault: false });

function setup() {
    const app = createTestingPaletteApp(selectDefaultTestProfilesAction);
    app.register("vitest", "Vitest");
    return {
        ...app,
        open: async (): Promise<void> => {
            app.open();
            await flushMicrotasks();
        },
        defaults: (group: typeof Run | typeof Debug) =>
            app.profiles.getGroupDefaultProfiles(group).map((p) => `${p.controllerId}/${p.label}`),
    };
}

describe("Test: Select Default Profile", () => {
    it("[api:TestRunProfile.isDefault] is in the palette while some group has several profiles", () => {
        const { adapter, paletteLabels } = setup();
        adapter.publishProfile(UNIT);
        adapter.publishProfile(NODE);
        expect(paletteLabels()).toEqual([]);
        adapter.publishProfile(SLOW);
        expect(paletteLabels()).toEqual([TITLE]);
        adapter.removeProfile("vitest", 2);
        expect(paletteLabels()).toEqual([]);
    });

    it("[api:TestRunProfile.isDefault] the only group with a choice opens at once, its defaults checked; Enter keeps the checks", async () => {
        const { adapter, register, rows, open, press, defaults } = setup();
        register("go", "Go");
        adapter.publishProfile(UNIT);
        adapter.publishProfile(SLOW);
        adapter.publishProfile(NODE);
        adapter.publishProfile(testProfile(Coverage, { label: "Cover" }));
        adapter.publishProfile(testProfile(Run, { controllerId: "go", label: "Package" }));
        await open();
        expect(rows()).toEqual([QUERY_ROW, "[✓] Unit Vitest", "[ ] Slow", "[✓] Package Go"]);
        await press("Space");
        await press("ArrowDown");
        await press("Space");
        expect(rows()).toEqual([QUERY_ROW, "[ ] Unit Vitest", "[✓] Slow", "[✓] Package Go"]);
        expect(defaults(Run)).toEqual(["vitest/Unit", "go/Package"]);
        await press("Enter");
        expect(rows()).toEqual([]);
        expect(defaults(Run)).toEqual(["vitest/Slow", "go/Package"]);
        expect(defaults(Debug)).toEqual(["vitest/Node"]);
    });

    it("[api:TestRunProfile.isDefault] with a choice in both groups it asks for the group first", async () => {
        const { adapter, rows, open, press, defaults } = setup();
        for (const profile of [UNIT, SLOW, NODE, ATTACH]) adapter.publishProfile(profile);
        await open();
        expect(rows()).toEqual(["Select the kind of profiles to set the default of", "Run", "Debug"]);
        await press("ArrowDown");
        await press("Enter");
        expect(rows()).toEqual([QUERY_ROW, "[✓] Node Vitest", "[ ] Attach"]);
        // No row is active at first: the second press goes to the second row.
        await press("ArrowDown");
        await press("ArrowDown");
        await press("Space");
        await press("Enter");
        expect(defaults(Debug)).toEqual(["vitest/Attach", "vitest/Node"]);
        expect(defaults(Run)).toEqual(["vitest/Unit"]);
    });

    it.each([
        [Run, "[✓] Unit Vitest", "[ ] Slow"],
        [Debug, "[✓] Node Vitest", "[ ] Attach"],
    ])("[api:TestRunProfile.isDefault] group %i as the argument is not asked for", async (group, ...expected) => {
        const { adapter, rows, execute } = setup();
        for (const profile of [UNIT, SLOW, NODE, ATTACH]) adapter.publishProfile(profile);
        void execute(group);
        await flushMicrotasks();
        expect(rows()).toEqual([QUERY_ROW, ...expected]);
    });

    it("[api:TestRunProfile.isDefault] Escape in either picker and nothing checked change nothing", async () => {
        const { adapter, rows, open, press, defaults, failures, execute, profiles } = setup();
        for (const profile of [UNIT, SLOW, NODE, ATTACH]) adapter.publishProfile(profile);
        let changes = 0;
        profiles.onDidChange(() => changes++);
        await open();
        await press("Escape");
        expect(rows()).toEqual([]);
        void execute(Run);
        await flushMicrotasks();
        await press("Space");
        await press("Escape");
        expect(rows()).toEqual([]);
        void execute(Run);
        await flushMicrotasks();
        await press("Space");
        await press("Enter");
        expect(rows()).toEqual([]);
        expect(defaults(Run)).toEqual(["vitest/Unit"]);
        expect(changes).toBe(0);
        expect(failures).toEqual([]);
    });

    it("[api:TestRunProfile.isDefault] typing hides no profile, as upstream's alwaysShow", async () => {
        const { adapter, rows, open, press } = setup();
        adapter.publishProfile(UNIT);
        adapter.publishProfile(SLOW);
        await open();
        await press("z");
        expect(rows()).toEqual(["z [ OK ]", "[✓] Unit", "[ ] Slow"]);
    });

    it("without a choice (a key binding) nothing opens", async () => {
        const { adapter, rows, execute, failures } = setup();
        adapter.publishProfile(UNIT);
        await execute();
        expect(rows()).toEqual([]);
        expect(failures).toEqual([]);
    });

    it("[api:TestRunProfile.isDefault] Run Tests goes with the chosen profile", async () => {
        const { quickInput, press } = createQuickPickApp();
        const { views, tests, profiles, registerController, runs } = setupExplorer({ quickInput });
        registerController("vitest", "Vitest");
        profiles.addProfile(UNIT);
        profiles.addProfile(SLOW);
        tests.publishDiff([add(wireItem(["vitest"], "Vitest"), 3), add(wireItem(["vitest", "adds"]), 0)]);
        const selecting = views.commands.execute("testing.selectDefaultTestProfiles");
        await flushMicrotasks();
        await press("Space");
        await press("ArrowDown");
        await press("Space");
        await press("Enter");
        await selecting;
        void views.commands.execute("testing.runAll");
        await flushMicrotasks();
        expect(runs.map((run) => run.requests.map((request) => request.profileId))).toEqual([[2]]);
    });
});
