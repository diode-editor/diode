import { describe, expect, it } from "vitest";

import { testProfile } from "../../../../../TestUtils/testingExplorerHarness.ts";
import { createTestingPaletteApp } from "../../../../../TestUtils/testingPaletteApp.ts";
import { TestRunProfileBitset } from "../../../api/common/testingWireTypes.ts";

import { configureTestProfilesAction } from "./testingActions.ts";

const { Run, Debug, Coverage } = TestRunProfileBitset;
const TITLE = "Test: Configure Test Profiles";

const setup = () => createTestingPaletteApp(configureTestProfilesAction);

describe("Test: Configure Test Profiles", () => {
    it("[api:TestRunProfile.configureHandler] is in the palette while some profile has a handler", () => {
        const { adapter, register, paletteLabels } = setup();
        register("vitest", "Vitest");
        adapter.publishProfile(testProfile(Run));
        expect(paletteLabels()).toEqual([]);
        adapter.updateProfile({ controllerId: "vitest", profileId: Run, update: { hasConfigurationHandler: true } });
        expect(paletteLabels()).toEqual([TITLE]);
        adapter.updateProfile({ controllerId: "vitest", profileId: Run, update: { hasConfigurationHandler: false } });
        expect(paletteLabels()).toEqual([]);
    });

    it("[api:TestRunProfile.configureHandler] a single configurable profile is still asked for; Enter calls its handler", async () => {
        const { adapter, configured, register, rows, open, press } = setup();
        register("vitest", "Vitest");
        adapter.publishProfile(testProfile(Run, { label: "Unit", hasConfigurationHandler: true }));
        adapter.publishProfile(testProfile(Debug, { label: "Debugger" }));
        open();
        expect(rows()).toEqual(["Select a profile to update", "Unit Vitest Run"]);
        expect(configured).toEqual([]);
        await press("Enter");
        expect(configured).toEqual([`vitest/${Run}`]);
        expect(rows()).toEqual([]);
    });

    it("[api:TestRunProfile.configureHandler] groups per controller in upstream's order, a separator over the first of each", async () => {
        const { adapter, configured, register, rows, open, press } = setup();
        const configurable = { hasConfigurationHandler: true };
        register("vitest", "Vitest");
        register("go", "Go");
        adapter.publishProfile(testProfile(Coverage, { label: "Cover", ...configurable }));
        adapter.publishProfile(testProfile(Debug, { label: "Attach", ...configurable }));
        adapter.publishProfile(testProfile(Run, { label: "All", ...configurable }));
        adapter.publishProfile(testProfile(Run, { profileId: 1, label: "Changed", ...configurable }));
        adapter.publishProfile(testProfile(Run, { controllerId: "go", label: "Package", ...configurable }));
        open();
        expect(rows()).toEqual([
            "Select a profile to update",
            "All Vitest Run",
            "Changed Vitest",
            "Attach Vitest Debug",
            "Cover Vitest Coverage",
            "Package Go Run",
        ]);
        for (let row = 0; row < 4; row++) await press("ArrowDown");
        await press("Enter");
        expect(configured).toEqual([`go/${Run}`]);
    });

    it("[api:TestRunProfile.configureHandler] a group as the argument lists only its profiles", async () => {
        const { adapter, configured, register, rows, execute, press } = setup();
        register("vitest", "Vitest");
        adapter.publishProfile(testProfile(Run, { label: "All", hasConfigurationHandler: true }));
        adapter.publishProfile(testProfile(Debug, { label: "Attach", hasConfigurationHandler: true }));
        void execute(Debug);
        expect(rows()).toEqual(["Select a profile to update", "Attach Vitest Debug"]);
        await press("Enter");
        expect(configured).toEqual([`vitest/${Debug}`]);
    });

    it("[api:TestRunProfile.configureHandler] Escape configures nothing; a removed profile and controller are not offered", async () => {
        const { adapter, configured, failures, register, rows, open, press } = setup();
        register("vitest", "Vitest");
        register("go", "Go");
        adapter.publishProfile(testProfile(Run, { label: "All", hasConfigurationHandler: true }));
        adapter.publishProfile(testProfile(Debug, { label: "Attach", hasConfigurationHandler: true }));
        adapter.publishProfile(testProfile(Run, { controllerId: "go", label: "Pkg", hasConfigurationHandler: true }));
        adapter.removeProfile("vitest", Debug);
        adapter.unregisterController("go");
        open();
        expect(rows()).toEqual(["Select a profile to update", "All Vitest Run"]);
        await press("Escape");
        expect(rows()).toEqual([]);
        expect(configured).toEqual([]);
        expect(failures).toEqual([]);
    });

    it("[api:TestRunProfile.configureHandler] typing hides no profile, as upstream's alwaysShow", async () => {
        const { adapter, configured, register, rows, open, press } = setup();
        register("vitest", "Vitest");
        adapter.publishProfile(testProfile(Run, { label: "All", hasConfigurationHandler: true }));
        open();
        await press("z");
        // The picker drops the separators while there is a query.
        expect(rows()).toEqual(["z", "All Vitest"]);
        await press("Enter");
        expect(configured).toEqual([`vitest/${Run}`]);
    });

    it("[api:TestRunProfile.configureHandler] a controller gone while the picker is open: the pick does nothing", async () => {
        const { adapter, configured, failures, register, open, press } = setup();
        register("vitest", "Vitest");
        adapter.publishProfile(testProfile(Run, { hasConfigurationHandler: true }));
        open();
        adapter.unregisterController("vitest");
        await press("Enter");
        expect(configured).toEqual([]);
        expect(failures).toEqual([]);
    });
});
