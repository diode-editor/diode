import { BoxConstraints, Offset, Point, Size } from "@tuidom/core/common/geometryPromitives";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";
import { describe, expect, it } from "vitest";

import { vars } from "../../../../../TestUtils/extensionTreeViewFixture.ts";
import { renderElement } from "../../../../../TestUtils/renderElement.ts";

import { PanelContainerElement } from "./panelContainerElement.ts";

// "OUT" → segment [1, 6) without a badge, [1, 9) with " 3 " in columns 6-8; "RUN" starts right after.
function twoTabs(): PanelContainerElement {
    const panel = new PanelContainerElement();
    panel.addView({ id: "a", title: "OUT", content: null });
    panel.addView({ id: "b", title: "RUN", content: null });
    return panel;
}

function tabRow(panel: PanelContainerElement, width = 24): string {
    return renderElement(panel, width, 3, { themeVars: true }).screenToString().split("\n")[0];
}

describe("PanelContainerElement — badge", () => {
    it("the count follows its own tab's title and pushes the next tab; null takes it away", () => {
        const panel = twoTabs();
        expect(tabRow(panel)).toBe("  OUT  RUN            × ");
        panel.setViewBadge("a", "3");
        expect(tabRow(panel)).toBe("  OUT  3  RUN         × ");
        panel.setViewBadge("ghost", "9");
        expect(tabRow(panel)).toBe("  OUT  3  RUN         × ");
        panel.setViewBadge("a", null);
        expect(tabRow(panel)).toBe("  OUT  RUN            × ");
    });

    it("the same count again asks for no redraw", () => {
        const panel = twoTabs();
        panel.setViewBadge("a", "3");
        tabRow(panel);
        panel.setViewBadge("a", "3");
        expect(panel.isLayoutDirty).toBe(false);
        panel.setViewBadge("a", "4");
        expect(panel.isLayoutDirty).toBe(true);
    });

    it("only the count's cells have the badge colors", () => {
        const panel = twoTabs();
        panel.setViewBadge("a", "3");
        const screen = renderElement(panel, 24, 3, { themeVars: true });
        const bg = Array.from({ length: 10 }, (_, x) => screen.getBgAt(new Point(x, 0)) === vars["badge.background"]);
        expect(bg.map((badge, x) => (badge ? x : -1)).filter((x) => x >= 0)).toEqual([6, 7, 8]);
        expect(screen.getFgAt(new Point(7, 0))).toBe(vars["badge.foreground"]);
    });

    it("the hit box includes the count", () => {
        const panel = twoTabs();
        panel.setViewBadge("a", "12");
        panel.localPosition = new Offset(0, 0);
        panel.layout(BoxConstraints.tight(new Size(24, 3)));
        expect(panel.inspectState().tabs).toEqual([
            { id: "a", title: "OUT", badge: "12", active: true, x: 1, width: 9, centerX: 5 },
            { id: "b", title: "RUN", badge: null, active: false, x: 10, width: 5, centerX: 12 },
        ]);
    });

    it("the active tab's controls stay after the counts", () => {
        const panel = twoTabs();
        panel.setViewActions("a", new TextLabelElement("ABCDEFGHIJ"));
        expect(tabRow(panel)).toBe("  OUT  RUN ABCDEFGHIJ × ");
        panel.setViewBadge("a", "3");
        expect(tabRow(panel)).toBe("  OUT  3  RUN ABCDEFG × ");
    });

    it("a panel narrower than the tab draws the part that fits", () => {
        const panel = twoTabs();
        panel.setViewBadge("a", "345");
        // The close button takes the last three columns.
        expect(tabRow(panel, 11)).toBe("  OUT  3 × ");
    });
});
