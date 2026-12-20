import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";
import { TestApp } from "@tuidom/testing/TestApp";
import { describe, expect, it } from "vitest";

import { computeThemeVars } from "../../../../platform/theme/browser/themeStyleVars.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import type { IStatusBarEntry } from "../../../services/statusbar/common/statusBarService.ts";
import { darkModernTheme } from "../../../services/themes/common/themes/darkModern.ts";

import { createStatusBarHarness } from "./statusBarComponent.testUtils.ts";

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

/** Mouse tokens are 1-based, screen coordinates are 0-based. */
function move(x: number): MouseToken {
    return {
        kind: "mouse",
        button: "none",
        x: x + 1,
        y: 1,
        action: "move",
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        raw: "",
    };
}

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
    const label = harness.component.view
        .getChildren()
        .find(
            (child): child is TextLabelElement => child instanceof TextLabelElement && child.getText() === " LSP down ",
        );
    if (label === undefined) throw new Error("no LSP down segment");
    const start = label.globalPosition.x;
    const cells = Array.from({ length: label.layoutSize.width }, (_, i) => start + i);
    return {
        app,
        cells,
        update: (patch) => {
            handle.update(patch);
            app.render();
        },
    };
}

describe("StatusBarComponent — an entry's error/warning kind", () => {
    it("[api:StatusBarItem.backgroundColor] an error entry is on the error background with the error foreground, edge spaces included", () => {
        const { app, cells } = setup({ kind: "error", color: "statusBar.background" });

        for (const x of cells) {
            expect(app.backend.getBgAt(new Point(x, 0))).toBe(vars["statusBarItem.errorBackground"]);
        }
        // The kind's foreground wins over the entry's color.
        expect(app.backend.getFgAt(new Point(cells[1], 0))).toBe(vars["statusBarItem.errorForeground"]);
        // The upstream Dark Modern default: darken(errorForeground, .4), white text.
        expect(vars["statusBarItem.errorBackground"]).toBe(0xc72e0f);
        expect(vars["statusBarItem.errorForeground"]).toBe(0xffffff);
    });

    it("a warning entry is on the warning background with the warning foreground", () => {
        const { app, cells } = setup({ kind: "warning" });

        expect(app.backend.getBgAt(new Point(cells[0], 0))).toBe(vars["statusBarItem.warningBackground"]);
        expect(app.backend.getFgAt(new Point(cells[1], 0))).toBe(vars["statusBarItem.warningForeground"]);
    });

    it("hovering a clickable error/warning entry paints it with that kind's hover colors", () => {
        for (const kind of ["error", "warning"] as const) {
            const { app, cells } = setup({ kind, onClick: () => undefined });

            app.backend.simulateMouse(move(cells[1]));
            app.render();

            for (const x of cells) {
                expect(app.backend.getBgAt(new Point(x, 0))).toBe(vars[`statusBarItem.${kind}HoverBackground`]);
            }
            expect(app.backend.getFgAt(new Point(cells[1], 0))).toBe(vars[`statusBarItem.${kind}HoverForeground`]);
        }
    });

    it("an inert error entry keeps its background under the mouse", () => {
        const { app, cells } = setup({ kind: "error" });

        app.backend.simulateMouse(move(cells[1]));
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
