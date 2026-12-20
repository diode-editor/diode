import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { TestApp } from "@tuidom/testing/TestApp";
import { describe, expect, it } from "vitest";

import { computeThemeVars } from "../../../../platform/theme/browser/themeStyleVars.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { darkModernTheme } from "../../../services/themes/common/themes/darkModern.ts";

import { mouse } from "../../../../../TestUtils/statusBarHoverHarness.ts";
import { createStatusBarHarness, segmentCells } from "./statusBarComponent.testUtils.ts";

// Dark Modern ships `statusBarItem.hoverBackground: #F1F1F133`, which the error/warning hover tokens default to.
// In VS Code that translucent white lies over the item's own error/warning background (`.error-kind a:hover`),
// so a hovered error item turns a lighter red, not the bar's hover gray.
const vars = computeThemeVars(WorkbenchTheme.fromThemeFile(darkModernTheme, {}, {}));

/** `top` is 0xAARRGGBB, `bottom` opaque 0xRRGGBB, as theme vars hold them. */
function over(top: number, bottom: number): number {
    const t = top & 0xffffff;
    const b = bottom & 0xffffff;
    const alpha = ((top >>> 24) & 0xff) / 255;
    let out = 0;
    for (const shift of [16, 8, 0]) {
        const channel = Math.round(((t >> shift) & 0xff) * alpha + ((b >> shift) & 0xff) * (1 - alpha));
        out |= channel << shift;
    }
    return out;
}

function hex(color: number): string {
    return `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;
}

describe("StatusBarComponent — hover of an error/warning entry in Dark Modern", () => {
    for (const kind of ["error", "warning"] as const) {
        it(`[api:StatusBarItem.backgroundColor] the translucent ${kind} hover background lies over the ${kind} background, not the bar's`, () => {
            const harness = createStatusBarHarness();
            harness.statusBarService.addEntry({
                id: "demo",
                text: "LSP down",
                alignment: "left",
                priority: 100,
                kind,
                onClick: () => undefined,
            });
            const app = TestApp.createWithContent(harness.component.view, new Size(60, 1), vars);
            app.render();
            const cells = segmentCells(harness.component.view, "LSP down");

            app.backend.simulateMouse(mouse(cells[1], 0));
            app.render();

            const expected = over(0x33f1f1f1, vars[`statusBarItem.${kind}Background`]);
            expect(hex(app.backend.getBgAt(new Point(cells[1], 0)))).toBe(hex(expected));
        });
    }
});
