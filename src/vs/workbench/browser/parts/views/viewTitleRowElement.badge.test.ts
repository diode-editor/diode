import { Point } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it } from "vitest";

import { vars } from "../../../../../TestUtils/extensionTreeViewFixture.ts";
import { renderElement } from "../../../../../TestUtils/renderElement.ts";

import { ViewTitleRowElement } from "./viewTitleRowElement.ts";

function headerRow(title: string): ViewTitleRowElement {
    const row = new ViewTitleRowElement(title, { chevron: false });
    row.setNerdFont(false);
    row.setSwitcher(true);
    return row;
}

function text(row: ViewTitleRowElement, width: number): string {
    return renderElement(row, width, 1, { themeVars: true }).screenToString().trimEnd();
}

describe("ViewTitleRowElement — badge", () => {
    it("the count follows the title and its switcher, before the description; null removes it", () => {
        const row = headerRow("DEMO");
        row.setDescription("main");
        row.setBadge("3");
        expect(text(row, 26)).toBe(" DEMO ▾  3  main        ⋯");
        row.setBadge("12");
        expect(text(row, 26)).toBe(" DEMO ▾  12  main       ⋯");
        row.setBadge(null);
        expect(text(row, 26)).toBe(" DEMO ▾  main           ⋯");
    });

    it("is drawn in the badge colors, the title next to it is not", () => {
        const row = headerRow("DEMO");
        row.setBadge("3");
        const screen = renderElement(row, 20, 1, { themeVars: true });
        // " DEMO" 0-4, " ▾ " 5-7, " 3 " 8-10.
        for (const x of [8, 9, 10]) expect(screen.getBgAt(new Point(x, 0))).toBe(vars["badge.background"]);
        expect(screen.getFgAt(new Point(9, 0))).toBe(vars["badge.foreground"]);
        expect(screen.getBgAt(new Point(7, 0))).not.toBe(vars["badge.background"]);
        expect(screen.getBgAt(new Point(11, 0))).not.toBe(vars["badge.background"]);
    });

    it("a narrow header clips the title, not the count", () => {
        const row = headerRow("A-REALLY-LONG-NAME");
        row.setBadge("7");
        expect(text(row, 18)).toBe(" A-REALLY ▾  7  ⋯");
    });
});
