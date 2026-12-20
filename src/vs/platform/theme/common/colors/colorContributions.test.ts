import { packRgb, packRgba } from "@tuidom/core/common/colorUtils";
import { describe, expect, it } from "vitest";

import { builtinThemes } from "../../../../workbench/services/themes/common/themes/builtinThemes.ts";
import { darkModernTheme } from "../../../../workbench/services/themes/common/themes/darkModern.ts";
import { lightModernTheme } from "../../../../workbench/services/themes/common/themes/lightModern.ts";
import { type ColorContribution, isColorReference } from "../colorRegistry.ts";
import { parseHexColor } from "../colorUtils.ts";
import { WorkbenchTheme } from "../workbenchTheme.ts";

import { baseColors } from "./baseColors.ts";
import { chartsColors } from "./chartsColors.ts";
import { COLOR_CONTRIBUTIONS, type IWorkbenchColors } from "./colorContributions.ts";
import { controlColors } from "./controlColors.ts";
import { debugColors } from "./debugColors.ts";
import { diffColors } from "./diffColors.ts";
import { editorColors } from "./editorColors.ts";
import { gitColors } from "./gitColors.ts";
import { scmGraphColors } from "./scmGraphColors.ts";
import { terminalColors } from "./terminalColors.ts";
import { testingColors } from "./testingColors.ts";
import { workbenchColors } from "./workbenchColors.ts";

/** Keep in sync with `getRequiredColor(...)` calls: a color without a registry default fails the test on themes lacking it. */
const REQUIRED_COLORS: (keyof IWorkbenchColors)[] = [
    "foreground",
    "sash.hoverBorder",
    "editor.foreground",
    "editor.background",
    "editorGroup.border",
    "editorGroupHeader.tabsBackground",
    "tab.activeBackground",
    "tab.activeForeground",
    "tab.inactiveBackground",
    "tab.inactiveForeground",
    "sideBar.background",
    "sideBar.foreground",
    "statusBar.background",
    "statusBar.foreground",
    "statusBarItem.hoverBackground",
    "statusBarItem.hoverForeground",
    "statusBarItem.errorBackground",
    "statusBarItem.errorForeground",
    "statusBarItem.errorHoverBackground",
    "statusBarItem.errorHoverForeground",
    "statusBarItem.warningBackground",
    "statusBarItem.warningForeground",
    "statusBarItem.warningHoverBackground",
    "statusBarItem.warningHoverForeground",
    "list.activeSelectionBackground",
    "list.activeSelectionForeground",
    "list.inactiveSelectionBackground",
    "list.inactiveSelectionForeground",
    "list.hoverBackground",
    "list.deemphasizedForeground",
    "list.errorForeground",
    "tree.indentGuidesStroke",
    "tree.inactiveIndentGuidesStroke",
    "button.background",
    "button.foreground",
    "button.hoverBackground",
    "button.secondaryBackground",
    "button.secondaryForeground",
    "button.secondaryHoverBackground",
    "menu.foreground",
    "menu.background",
    "menu.selectionForeground",
    "menu.selectionBackground",
    "menu.border",
    "menu.separatorBackground",
];

describe("default color registry coverage", () => {
    it("registers editorGroup.border with the vscode defaults and lets themes override it", () => {
        const dark = WorkbenchTheme.fromThemeFile({ type: "dark", colors: {} });
        const light = WorkbenchTheme.fromThemeFile({ type: "light", colors: {} });
        const themed = WorkbenchTheme.fromThemeFile({ type: "dark", colors: { "editorGroup.border": "#34352f" } });
        expect(dark.getColor("editorGroup.border")).toBe(parseHexColor("#444444"));
        expect(light.getColor("editorGroup.border")).toBe(parseHexColor("#E7E7E7"));
        expect(themed.getColor("editorGroup.border")).toBe(parseHexColor("#34352f"));
    });

    for (const themeFile of builtinThemes) {
        it(`resolves every required color for "${themeFile.name ?? "Unnamed"}"`, () => {
            const theme = WorkbenchTheme.fromThemeFile(themeFile);
            for (const key of REQUIRED_COLORS) {
                expect(() => theme.getRequiredColor(key), `missing "${key}"`).not.toThrow();
            }
        });
    }

    it("tree indent guides take upstream defaults; the inactive stroke is the active one at 40% alpha", () => {
        const dark = WorkbenchTheme.fromThemeFile(darkModernTheme);
        expect(dark.getRequiredColor("tree.indentGuidesStroke")).toBe(packRgb(0x58, 0x58, 0x58));
        expect(dark.getRequiredColor("tree.inactiveIndentGuidesStroke")).toBe(packRgba(0x58, 0x58, 0x58, 0x66));
        const light = WorkbenchTheme.fromThemeFile(lightModernTheme);
        expect(light.getRequiredColor("tree.indentGuidesStroke")).toBe(packRgb(0xa9, 0xa9, 0xa9));
        expect(light.getRequiredColor("tree.inactiveIndentGuidesStroke")).toBe(packRgba(0xa9, 0xa9, 0xa9, 0x66));
    });

    it("[api:StatusBarItem.backgroundColor] status bar error/warning colors take the upstream defaults; hover follows the plain hover", () => {
        const dark = WorkbenchTheme.fromThemeFile(darkModernTheme);
        expect(dark.getRequiredColor("statusBarItem.errorBackground")).toBe(packRgb(0xc7, 0x2e, 0x0f));
        expect(dark.getRequiredColor("statusBarItem.warningBackground")).toBe(packRgb(0x7a, 0x64, 0x00));
        expect(dark.getRequiredColor("statusBarItem.errorForeground")).toBe(packRgb(0xff, 0xff, 0xff));
        expect(dark.getRequiredColor("statusBarItem.warningHoverBackground")).toBe(
            dark.getRequiredColor("statusBarItem.hoverBackground"),
        );
        // Light Modern ships its own error background (as upstream): the registry default shows on a bare light theme.
        const light = WorkbenchTheme.fromThemeFile({ type: "light", colors: {} });
        expect(light.getRequiredColor("statusBarItem.errorBackground")).toBe(packRgb(0x61, 0x17, 0x08));
        expect(light.getRequiredColor("statusBarItem.warningBackground")).toBe(packRgb(0x72, 0x51, 0x02));
        expect(light.getRequiredColor("statusBarItem.errorHoverForeground")).toBe(
            light.getRequiredColor("statusBarItem.hoverForeground"),
        );
    });

    /** On the registry, not on themes: a theme may accidentally mask a broken reference. */
    it("reference defaults point at registered keys with defaults and form no cycles", () => {
        const contributions: ColorContribution = COLOR_CONTRIBUTIONS;
        for (const [key, definition] of Object.entries(contributions)) {
            if (definition.defaults === null) continue;
            for (const kind of ["dark", "light"] as const) {
                const trail = [key];
                let value = definition.defaults[kind];
                while (isColorReference(value)) {
                    expect(trail, `reference cycle ${[...trail, value].join(" → ")}`).not.toContain(value);
                    const target = contributions[value];
                    expect(target, `"${key}" (${kind}) references unregistered "${value}"`).toBeDefined();
                    expect(target.defaults, `"${value}" has no defaults, but "${key}" references it`).not.toBeNull();
                    trail.push(value);
                    value = target.defaults![kind];
                }
                expect(value, `"${trail.at(-1) ?? key}" (${kind}): not hex`).toMatch(
                    /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/,
                );
            }
        }
    });

    it("group files declare disjoint key sets (a spread would silently override a duplicate)", () => {
        const groups = [
            baseColors,
            controlColors,
            editorColors,
            diffColors,
            workbenchColors,
            gitColors,
            scmGraphColors,
            terminalColors,
            chartsColors,
            testingColors,
            debugColors,
        ];
        const totalKeys = groups.reduce((sum, group) => sum + Object.keys(group).length, 0);
        expect(Object.keys(COLOR_CONTRIBUTIONS)).toHaveLength(totalKeys);
    });
});
