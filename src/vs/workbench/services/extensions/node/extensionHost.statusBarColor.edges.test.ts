import { packRgb } from "@tuidom/core/common/colorUtils";
import { Point } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it } from "vitest";

import { createExtensionTestHarness, extensionFixture } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { renderElement } from "../../../../../TestUtils/renderElement.ts";
import { createTestContextMenuService } from "../../../../../TestUtils/testContextMenuService.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import type { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { NULL_STATE_SERVICE } from "../../../../platform/state/common/nullStateService.ts";
import { computeThemeVars } from "../../../../platform/theme/browser/themeStyleVars.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { CommandServiceAdapter } from "../../../api/browser/commandServiceAdapter.ts";
import { ExtensionStatusBarAdapter } from "../../../api/browser/extensionStatusBarAdapter.ts";
import type { ICommandService } from "../../../api/common/iCommandService.ts";
import { type IThemeColorResolver, NULL_THEME_COLOR_RESOLVER } from "../../../api/common/iThemeColorResolver.ts";
import { createStatusBarHover } from "../../../browser/parts/statusbar/statusBarComponent.testUtils.ts";
import { StatusBarComponent } from "../../../browser/parts/statusbar/statusBarComponent.ts";
import { StatusBarService } from "../../../services/statusbar/common/statusBarService.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";
import { lightPlusTheme } from "../../../services/themes/common/themes/lightPlus.ts";

const DARK = computeThemeVars(WorkbenchTheme.fromThemeFile(darkPlusTheme));
const LIGHT = computeThemeVars(WorkbenchTheme.fromThemeFile(lightPlusTheme));
const RED = packRgb(0xf4, 0x42, 0x42);

/** The theme colors the status bar may use: those of the theme its vars come from. */
function themeColorsOf(vars: Record<string, number>): IThemeColorResolver {
    return { ...NULL_THEME_COLOR_RESOLVER, resolve: (id) => vars[id] };
}

async function makeHarness() {
    const bar = new StatusBarService(NULL_STATE_SERVICE);
    let registry: CommandRegistry | null = null;
    const reg = (): CommandRegistry => {
        if (registry === null) throw new Error("harness is not built yet");
        return registry;
    };
    const commands: ICommandService = {
        execute: (id, args) => new CommandServiceAdapter(reg()).execute(id, args),
        holdInputUntil: () => undefined,
        listCommandIds: () => [],
        registerProxy: (id, invoke, title) => new CommandServiceAdapter(reg()).registerProxy(id, invoke, title),
    };
    const adapter = new ExtensionStatusBarAdapter(bar, commands, undefined, undefined, themeColorsOf(DARK));
    const harness = await createExtensionTestHarness({
        initialFile: { name: "main.ts", content: "x\n" },
        statusBarItemSink: adapter,
        extensions: [extensionFixture("test.statusBar", "createsStatusBarItem.cjs")],
    });
    registry = harness.commandRegistry;
    await settle();
    const component = new StatusBarComponent(bar, createTestContextMenuService(), createStatusBarHover());
    const fgOf = (text: string, vars: Record<string, number> = DARK): number => {
        const backend = renderElement(component.view, 60, 1, { styleVars: vars });
        const x = backend.screenToString().indexOf(text);
        expect(x).toBeGreaterThanOrEqual(0);
        return backend.getFgAt(new Point(x, 0));
    };
    const run = async (id: string, ...args: unknown[]): Promise<void> => {
        await harness.commandRegistry.execute(id, ...args);
        await settle();
    };
    return { harness, fgOf, run };
}

describe("StatusBarItem.color — edges (subprocess)", () => {
    it("a color set while the item is hidden is there once it is shown again", async () => {
        const { harness, fgOf, run } = await makeHarness();
        try {
            await run("test.statusBar.hide");
            await run("test.statusBar.setColor", "#f44242");
            await run("test.statusBar.show");
            expect(fgOf("Demo")).toBe(RED);
        } finally {
            await harness.dispose();
        }
    });

    it("the color survives a text change", async () => {
        const { harness, fgOf, run } = await makeHarness();
        try {
            await run("test.statusBar.setColor", "#f44242");
            await run("test.statusBar.setText", "Other");
            expect(fgOf("Other")).toBe(RED);
        } finally {
            await harness.dispose();
        }
    });

    it.each([
        ["#f00", packRgb(0xff, 0, 0)],
        ["#F44242", RED],
        ["rgb(244, 66, 66)", RED],
        ["red", packRgb(0xff, 0, 0)],
    ])("CSS color %s paints the text", async (css, expected) => {
        const { harness, fgOf, run } = await makeHarness();
        try {
            await run("test.statusBar.setColor", css);
            expect(fgOf("Demo")).toBe(expected);
        } finally {
            await harness.dispose();
        }
    });

    // In the live app such an item kills Diode: the style resolution throws "unknown color token" on render.
    it("an unknown theme color id leaves the bar's own foreground instead of throwing", async () => {
        const { harness, fgOf, run } = await makeHarness();
        try {
            await run("test.statusBar.setColor", { themeColor: "no.such.color" });
            expect(fgOf("Demo")).toBe(DARK["statusBar.foreground"]);
        } finally {
            await harness.dispose();
        }
    });

    // Ids VS Code documents for status bar items (and its generic error color) that Diode's theme lacks.
    it.each(["statusBarItem.errorForeground", "statusBarItem.warningForeground", "errorForeground"])(
        "a VS Code theme color %s renders the bar",
        async (id) => {
            const { harness, fgOf, run } = await makeHarness();
            try {
                await run("test.statusBar.setColor", { themeColor: id });
                expect(() => fgOf("Demo")).not.toThrow();
            } finally {
                await harness.dispose();
            }
        },
    );

    it("a theme color follows the theme: the light theme paints it with the light value", async () => {
        const { harness, fgOf, run } = await makeHarness();
        try {
            await run("test.statusBar.setColor", { themeColor: "editorError.foreground" });
            expect(LIGHT["editorError.foreground"]).not.toBe(DARK["editorError.foreground"]);
            expect(fgOf("Demo", LIGHT)).toBe(LIGHT["editorError.foreground"]);
        } finally {
            await harness.dispose();
        }
    });

    it("one item's color does not leak onto its neighbour", async () => {
        const { harness, fgOf, run } = await makeHarness();
        try {
            await run("test.statusBar.createLeft");
            await run("test.statusBar.setColor", "#f44242");
            expect(fgOf("Demo")).toBe(RED);
            expect(fgOf("L-high")).toBe(DARK["statusBar.foreground"]);
        } finally {
            await harness.dispose();
        }
    });
});
