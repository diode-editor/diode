import { describe, expect, it, vi } from "vitest";

import { simulateClick } from "../../../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import {
    add,
    type ISetupOptions,
    setupExplorer,
    testProfile,
    wireItem,
} from "../../../../../TestUtils/testingExplorerHarness.ts";
import { testId } from "../../../../../TestUtils/testTree.ts";
import { flushMicrotasks } from "../../../../../TestUtils/timing.ts";
import {
    type IWireTestRunProfile,
    TestItemExpandState,
    TestRunProfileBitset,
} from "../../../api/common/testingWireTypes.ts";

import { TESTING_EXPLORER_VIEW_ID, TESTING_VIEWLET_ID } from "./testingExplorerView.ts";

// The dropdown of Run Tests and Debug Tests in the title (upstream `getRunGroupDropdown`): the arrow comes with the
// group's second profile, its menu runs the visible tests with the picked one.

const { NotExpandable, Expanded } = TestItemExpandState;
const { Run, Debug, Coverage } = TestRunProfileBitset;

/** The dropdowns' arrows; the container switcher's chevron is the same glyph, but no bar follows it. */
const ARROWS = /▾(?= │)/g;

const RUN = testProfile(Run, { profileId: 1, label: "Run" });
const SLOW = testProfile(Run, { profileId: 2, label: "Run (slow)", isDefault: false });
const NODE = testProfile(Debug, { profileId: 3, label: "Node" });
const ATTACH = testProfile(Debug, { profileId: 4, label: "Attach", isDefault: false });
const TAGGED = testProfile(Run, { profileId: 5, label: "Browser", isDefault: false, tag: "vitest\0browser" });

/** `vitest` → `alpha`, `beta` (tagged `browser`), with the given profiles. */
async function setup(profiles: readonly IWireTestRunProfile[], options: ISetupOptions = {}) {
    const explorer = setupExplorer(options);
    explorer.registerController("vitest", "Vitest");
    for (const profile of profiles) explorer.profiles.addProfile(profile);
    explorer.tests.publishDiff([
        add(wireItem(["vitest"], "Vitest"), Expanded),
        add(wireItem(["vitest", "alpha"]), NotExpandable),
        add(wireItem(["vitest", "beta"], "beta", { tags: ["vitest\0browser"] }), NotExpandable),
    ]);
    await explorer.waitFrame((text) => text.includes(" alpha") && text.includes(" beta"));
    const title = (): string => explorer.lines()[0].trimEnd();
    return {
        ...explorer,
        title,
        /** Clicks the title's `index`-th arrow. */
        openDropdown: (index = 0): void => {
            const x = [...title().matchAll(ARROWS)][index].index;
            explorer.click(x, 0);
        },
        /** The menu's rows: a separator as "-", a disabled one in brackets. */
        menu: (): string[] =>
            explorer.menuEntries().map((entry) => {
                if (entry.type === "separator") return "-";
                return entry.type !== "submenu" && entry.disabled === true ? `[${entry.label}]` : entry.label;
            }),
        pick: async (label: string): Promise<void> => {
            explorer.selectMenu(label);
            await flushMicrotasks();
        },
        asked: () => explorer.runs.flatMap((run) => run.requests),
    };
}

describe("Test Explorer — the profiles' dropdown in the title", () => {
    it("[api:TestController.createRunProfile] the arrow is there while the group has several profiles, on the fly", async () => {
        const { title, profiles } = await setup([RUN, NODE]);
        expect(title()).toMatch(/ ▷ │ \S │/);
        expect(title()).not.toMatch(ARROWS);
        profiles.addProfile(SLOW);
        expect(title()).toMatch(/ ▷ ▾ │ \S │/);
        // No context key changes with the second group's choice.
        profiles.addProfile(ATTACH);
        expect(title()).toMatch(/ ▷ ▾ │ \S ▾ │/);
        profiles.removeProfile("vitest", SLOW.profileId);
        expect(title()).toMatch(/ ▷ │ \S ▾ │/);
        profiles.removeProfile("vitest", ATTACH.profileId);
        expect(title()).not.toMatch(ARROWS);
    });

    it("[api:TestRunProfile.label] the arrow opens the profiles under their controllers, then the two commands", async () => {
        const { openDropdown, menu, title, registerController, profiles, views } = await setup([
            { ...RUN, hasConfigurationHandler: true },
            SLOW,
            NODE,
            ATTACH,
        ]);
        registerController("go", "Go");
        registerController("empty", "Empty");
        profiles.addProfile(testProfile(Run, { controllerId: "go", label: "Package", isDefault: false }));
        profiles.addProfile(testProfile(Coverage, { controllerId: "empty", label: "Cover" }));
        openDropdown();
        expect(menu()).toEqual([
            "[Vitest]",
            "Run (Default)",
            "Run (slow)",
            "[Go]",
            "Package",
            "-",
            "Select Default Profile",
            "Configure Test Profiles",
        ]);
        const popup = views.shown.at(-1)!;
        expect(popup.getAnchor()).toEqual({ screenX: title().indexOf("▷ ▾") + 2, screenY: 0 });
        expect(popup.getOwner()).toBe(views.paneView(TESTING_VIEWLET_ID));
        openDropdown(1);
        // Nothing to configure among the Debug profiles.
        expect(menu()).toEqual(["[Vitest]", "Node (Default)", "Attach", "-", "Select Default Profile"]);
    });

    it("[api:TestRunProfile.label] a chosen default is marked in the next menu", async () => {
        const { openDropdown, menu, profiles } = await setup([RUN, SLOW]);
        profiles.setGroupDefaultProfiles(Run, [SLOW]);
        openDropdown();
        expect(menu().slice(0, 3)).toEqual(["[Vitest]", "Run (slow) (Default)", "Run"]);
    });

    it("[api:TestController.createRunProfile] a profile runs all the tests with it; the button still takes the default", async () => {
        const { openDropdown, pick, asked, runs, title, click, waitFrame } = await setup([RUN, SLOW]);
        openDropdown();
        await pick("Run (slow)");
        expect(asked()).toMatchObject([
            { controllerId: "vitest", profileId: 2, testIds: ["vitest"], excludeExtIds: [] },
        ]);
        // Cancel Test Run is in the button's place, without an arrow.
        await waitFrame((text) => text.includes("■"));
        expect(title()).not.toMatch(ARROWS);
        runs[0].finish();
        // The row under the cursor has a ▷ of its own.
        await waitFrame(() => title().includes("▷"));
        click(title().indexOf("▷"), 0);
        await vi.waitFor(() => {
            expect(asked()).toHaveLength(2);
        });
        expect(asked()[1]).toMatchObject({ profileId: 1, testIds: ["vitest"] });
    });

    it("[api:TestController.createRunProfile] only the profile's own controller runs", async () => {
        const { openDropdown, pick, asked, registerController, profiles, tests } = await setup([RUN]);
        registerController("go", "Go");
        profiles.addProfile(testProfile(Run, { controllerId: "go", label: "Package" }));
        tests.publishDiff([add(wireItem(["go"], "Go"), Expanded), add(wireItem(["go", "pkg"]), NotExpandable)]);
        openDropdown();
        await pick("Package (Default)");
        expect(asked()).toMatchObject([{ controllerId: "go", testIds: ["go"], excludeExtIds: [] }]);
        expect(asked()).toHaveLength(1);
    });

    it("[api:TestController.createRunProfile] under a filter: the tests it shows that the profile can run", async () => {
        const { openDropdown, pick, asked, component } = await setup([RUN, SLOW, TAGGED]);
        const filter = (text: string): void => {
            component.filterInput.onChange?.(text);
        };
        filter("alpha");
        openDropdown();
        // `alpha` has no `browser` tag: nothing to run.
        await pick("Browser");
        expect(asked()).toEqual([]);
        await pick("Run (slow)");
        expect(asked()).toMatchObject([{ profileId: 2, testIds: [testId("vitest", "alpha")] }]);
        filter("a");
        await pick("Browser");
        expect(asked()[1]).toMatchObject({ profileId: 5, testIds: [testId("vitest", "beta")] });
    });

    it("[api:TestController.createRunProfile] a filter that matches a suite excludes what it hides under it", async () => {
        const { openDropdown, pick, asked, component, tests } = await setup([RUN, SLOW]);
        tests.publishDiff([
            add(wireItem(["vitest", "suite"]), Expanded),
            add(wireItem(["vitest", "suite", "one"]), NotExpandable),
            add(wireItem(["vitest", "suite", "two"]), NotExpandable),
        ]);
        component.filterInput.onChange?.("suite, !two");
        openDropdown();
        await pick("Run (slow)");
        expect(asked()).toMatchObject([
            { testIds: [testId("vitest", "suite")], excludeExtIds: [testId("vitest", "suite", "two")] },
        ]);
    });

    it.each([
        ["Select Default Profile", "testing.selectDefaultTestProfiles"],
        ["Configure Test Profiles", "testing.configureProfile"],
    ])("%s runs its command for the button's group", async (label, command) => {
        const { openDropdown, pick, views } = await setup([RUN, NODE, { ...ATTACH, hasConfigurationHandler: true }]);
        const execute = vi.spyOn(views.commands, "execute").mockReturnValue(undefined);
        openDropdown();
        await pick(label);
        expect(execute.mock.calls).toEqual([[command, Debug]]);
    });

    it("in the panel the view's tab bar has the arrow too", async () => {
        const { views, menu } = await setup([RUN, SLOW]);
        views.service.moveViewToLocation(TESTING_EXPLORER_VIEW_ID, "panel");
        const container = views.service.getViewContainerByViewId(TESTING_EXPLORER_VIEW_ID)!;
        views.panelService.setActiveView(container);
        const strip = views.tabActions(container)!;
        const app = TestApp.createWithContent(strip);
        app.render();
        const line = app.backend.screenToString().split("\n")[0];
        expect(line).toContain(" ▷ ▾ │");
        simulateClick(app, line.indexOf("▷ ▾") + 2, 0);
        expect(menu().slice(0, 3)).toEqual(["[Vitest]", "Run (Default)", "Run (slow)"]);
    });

    it("a 30-column sidebar clips the title, not the buttons", async () => {
        const { title } = await setup([RUN, SLOW, NODE, ATTACH], { width: 30 });
        expect(title()).toMatch(/^ T.* ▷ ▾ │ \S ▾ │.* ⋯$/);
    });
});
