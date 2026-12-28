import { Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it } from "vitest";

import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { testProfile } from "../../../../../TestUtils/testingExplorerHarness.ts";
import { makeTestingServices } from "../../../../../TestUtils/testingServices.ts";
import { flushMicrotasks } from "../../../../../TestUtils/timing.ts";
import { registerAction } from "../../../../platform/actions/common/commandAction.ts";
import { MenuRegistry } from "../../../../platform/actions/common/menuRegistry.ts";
import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { ContextKeyServiceDIToken } from "../../../../platform/contextkey/common/contextKeyService.ts";
import type { ServiceAccessor } from "../../../../platform/instantiation/common/diContainer.ts";
import { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { NULL_LOGGER } from "../../../../platform/log/common/nullLogService.ts";
import { TestRunProfileBitset } from "../../../api/common/testingWireTypes.ts";
import { menuItemsOfAction } from "../../../browser/actions/menuContributions.ts";
import { QuickInputComponent } from "../../../browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputService, QuickInputServiceDIToken } from "../../../browser/parts/quickinput/quickInputService.ts";
import { CommandsQuickAccessProvider } from "../../quickaccess/browser/commandsQuickAccessProvider.ts";
import { TestProfileServiceDIToken } from "../common/testProfileService.ts";
import { TestServiceDIToken } from "../common/testService.ts";

import { configureTestProfilesAction } from "./testingActions.ts";

const { Run, Debug, Coverage } = TestRunProfileBitset;
const TITLE = "Test: Configure Test Profiles";

/** The controllers as the subprocess registers them, the palette and the picker of the app. */
function setup() {
    const { adapter, tests, profiles, contextKeys } = makeTestingServices();
    const component = new QuickInputComponent();
    const body = new BodyElement();
    const app = TestApp.create(body, new Size(80, 16));
    component.attachHost(body);
    const services = new Map<unknown, unknown>([
        [TestServiceDIToken, tests],
        [TestProfileServiceDIToken, profiles],
        [ContextKeyServiceDIToken, contextKeys],
        [QuickInputServiceDIToken, new QuickInputService(component)],
    ]);
    const failures: string[] = [];
    const commands = new CommandRegistry({ ...NULL_LOGGER, error: (message) => failures.push(message) });
    const keybindings = new KeybindingRegistry();
    const accessor = { get: (token: unknown) => services.get(token) } as unknown as ServiceAccessor;
    registerAction(commands, keybindings, accessor, configureTestProfilesAction);
    const menus = new MenuRegistry(commands, keybindings, contextKeys, menuItemsOfAction(configureTestProfilesAction));
    const palette = new CommandsQuickAccessProvider(commands, keybindings, contextKeys, menus, {
        getActiveEditor: () => null,
    });
    const configured: string[] = [];
    const register = (controllerId: string, label: string): void => {
        adapter.registerController(
            { controllerId, label, canRefresh: false },
            {
                expandTest: () => Promise.resolve(),
                refreshTests: () => Promise.resolve(),
                runTests: () => Promise.resolve([]),
                cancelTestRun: () => undefined,
                configureRunProfile: (profileId) => configured.push(`${controllerId}/${profileId}`),
            },
        );
    };
    /** The rows of the frame between the borders, blanks collapsed. */
    const rows = (): string[] => {
        app.render();
        return app.backend
            .screenToString()
            .split("\n")
            .map((line) =>
                line
                    .replace(/[│─┌┐└┘├┤╭╮╰╯]/g, " ")
                    .replace(/\s+/g, " ")
                    .trim(),
            )
            .filter((line) => line !== "");
    };
    return {
        adapter,
        configured,
        /** The commands that failed: the registry logs them. */
        failures,
        register,
        rows,
        paletteLabels: () => palette.getItems(">Configure Test").map((item) => item.label),
        /** Picks the command in the palette. */
        open: (): void => {
            palette.getItems(">Configure Test")[0].accept?.();
        },
        press: async (key: string): Promise<void> => {
            app.sendKey(key);
            await flushMicrotasks();
        },
    };
}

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
