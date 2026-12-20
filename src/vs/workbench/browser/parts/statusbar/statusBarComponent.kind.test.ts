import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { TestApp } from "@tuidom/testing/TestApp";
import { describe, expect, it } from "vitest";

import { mouse } from "../../../../../TestUtils/statusBarHoverHarness.ts";
import { computeThemeVars } from "../../../../platform/theme/browser/themeStyleVars.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import type { IStatusBarEntry } from "../../../services/statusbar/common/statusBarService.ts";
import { darkModernTheme } from "../../../services/themes/common/themes/darkModern.ts";

import { createStatusBarHarness, segmentCells } from "./statusBarComponent.testUtils.ts";

/** Hover colors of their own, so a kind's hover can't pass for the plain `statusBarItem.hover*`. */
const vars = computeThemeVars(
    WorkbenchTheme.fromThemeFile(
        darkModernTheme,
        {},
        {
            "statusBarItem.errorHoverBackground": "#112233",
            "statusBarItem.errorHoverForeground": "#445566",
            "statusBarItem.warningHoverBackground": "#778899",
            "statusBarItem.warningHoverForeground": "#AABBCC",
        },
    ),
);

const KINDS = ["error", "warning"] as const;

function setup(entry: Partial<IStatusBarEntry>): {
    app: TestApp;
    cells: number[];
    update: (patch: Partial<IStatusBarEntry>) => void;
} {
    const harness = createStatusBarHarness();
    const handle = harness.statusBarService.addEntry({
        id: "demo",
        text: "LSP down",
        alignment: "left",
        priority: 100,
        ...entry,
    });
    const app = TestApp.createWithContent(harness.component.view, new Size(60, 1), vars);
    app.render();
    return {
        app,
        cells: segmentCells(harness.component.view, "LSP down"),
        update: (patch) => {
            handle.update(patch);
            app.render();
        },
    };
}

describe("StatusBarComponent — an entry's error/warning kind", () => {
    it("[api:StatusBarItem.backgroundColor] the whole segment, edge spaces included, takes the kind's background and foreground over its color", () => {
        for (const kind of KINDS) {
            const { app, cells } = setup({ kind, color: "statusBar.background" });

            for (const x of cells) {
                expect(app.backend.getBgAt(new Point(x, 0))).toBe(vars[`statusBarItem.${kind}Background`]);
            }
            expect(app.backend.getFgAt(new Point(cells[1], 0))).toBe(vars[`statusBarItem.${kind}Foreground`]);
        }
    });

    it("hovering a clickable error/warning entry paints it with that kind's hover colors", () => {
        for (const kind of KINDS) {
            const { app, cells } = setup({ kind, onClick: () => undefined });

            app.backend.simulateMouse(mouse(cells[1], 0));
            app.render();

            for (const x of cells) {
                expect(app.backend.getBgAt(new Point(x, 0))).toBe(vars[`statusBarItem.${kind}HoverBackground`]);
            }
            expect(app.backend.getFgAt(new Point(cells[1], 0))).toBe(vars[`statusBarItem.${kind}HoverForeground`]);
        }
    });

    it("an inert error entry keeps its background under the mouse", () => {
        const { app, cells } = setup({ kind: "error" });

        app.backend.simulateMouse(mouse(cells[1], 0));
        app.render();

        expect(app.backend.getBgAt(new Point(cells[1], 0))).toBe(vars["statusBarItem.errorBackground"]);
    });

    it("removing the kind brings back the bar's background and the entry's own color", () => {
        const { app, cells, update } = setup({ kind: "error", color: "editorWarning.foreground" });

        update({ kind: undefined });

        expect(app.backend.getBgAt(new Point(cells[1], 0))).toBe(vars["statusBar.background"]);
        expect(app.backend.getFgAt(new Point(cells[1], 0))).toBe(vars["editorWarning.foreground"]);
    });
});
