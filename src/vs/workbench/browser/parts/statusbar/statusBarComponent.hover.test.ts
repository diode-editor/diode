import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it } from "vitest";

import { mouse } from "../../../../../TestUtils/statusBarHoverHarness.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";

import { createStatusBarHarness, segmentCells } from "./statusBarComponent.testUtils.ts";

const theme = WorkbenchTheme.fromThemeFile(darkPlusTheme);
const HOVER_BG = theme.getRequiredColor("statusBarItem.hoverBackground");
const HOVER_FG = theme.getRequiredColor("statusBarItem.hoverForeground");
const BAR_BG = theme.getRequiredColor("statusBar.background");

interface HoverHarness {
    app: TestApp;
    cellsOf: (text: string) => number[];
}

/** The terminal segment's text depends on env, so positions come from the actual label geometry. */
function setup(): HoverHarness {
    const harness = createStatusBarHarness();
    harness.statusBarService.addEntry({
        id: "alpha",
        name: "Alpha",
        text: "Alpha",
        alignment: "left",
        priority: 10,
        onClick: () => undefined,
    });
    harness.statusBarService.addEntry({ id: "beta", name: "Beta", text: "Beta", alignment: "left", priority: 5 });
    harness.statusBarService.addEntry({
        id: "gamma",
        name: "Gamma",
        text: "Gamma",
        alignment: "left",
        priority: 1,
        onClick: () => undefined,
    });
    const app = TestApp.createWithContent(harness.component.view, new Size(60, 1));
    app.render();

    const cellsOf = (text: string): number[] => segmentCells(harness.component.view, text);

    return { app, cellsOf };
}

describe("StatusBarComponent hover", () => {
    it("a clickable segment under the mouse is painted with statusBarItem.hover*", () => {
        const { app, cellsOf } = setup();
        const cells = cellsOf("Alpha");

        app.backend.simulateMouse(mouse(cells[1], 0));
        app.render();

        // The highlight covers the edge spaces too: the whole segment block, not just the text.
        for (const x of cells) {
            expect(app.backend.getBgAt(new Point(x, 0))).toBe(HOVER_BG);
        }
        expect(app.backend.getFgAt(new Point(cells[1], 0))).toBe(HOVER_FG);
    });

    it("an inert segment under the mouse is not highlighted", () => {
        const { app, cellsOf } = setup();
        const cells = cellsOf("Beta");

        app.backend.simulateMouse(mouse(cells[1], 0));
        app.render();

        for (const x of cells) {
            expect(app.backend.getBgAt(new Point(x, 0))).toBe(BAR_BG);
        }
    });

    it("the mouse leaving the segment clears the highlight", () => {
        const { app, cellsOf } = setup();
        const cells = cellsOf("Alpha");

        app.backend.simulateMouse(mouse(cells[1], 0));
        app.render();
        expect(app.backend.getBgAt(new Point(cells[1], 0))).toBe(HOVER_BG);

        app.backend.simulateMouse(mouse(59, 0));
        app.render();
        expect(app.backend.getBgAt(new Point(cells[1], 0))).toBe(BAR_BG);
    });

    it("the highlight follows the mouse: a neighboring clickable segment takes it over", () => {
        const { app, cellsOf } = setup();
        const alpha = cellsOf("Alpha");
        const gamma = cellsOf("Gamma");

        app.backend.simulateMouse(mouse(alpha[1], 0));
        app.render();
        app.backend.simulateMouse(mouse(gamma[1], 0));
        app.render();

        expect(app.backend.getBgAt(new Point(gamma[1], 0))).toBe(HOVER_BG);
        expect(app.backend.getBgAt(new Point(alpha[1], 0))).toBe(BAR_BG);
    });
});
