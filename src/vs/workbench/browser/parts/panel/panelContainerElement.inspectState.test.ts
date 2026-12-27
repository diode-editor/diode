import { BoxConstraints, Offset, Size } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it } from "vitest";

import { PanelContainerElement } from "./panelContainerElement.ts";

// Tab row geometry (see TAB_INDENT=1, TAB_PAD=1; the tab row is the first row):
// "PROBLEMS" (8) → segment [1, 11); "OUTPUT" (6) → [11, 19).
// The `×` button is the three rightmost columns: at width 40 that is [37, 40).
describe("PanelContainerElement.inspectState", () => {
    it("reports tabs with absolute hit geometry and the active id", () => {
        const panel = new PanelContainerElement();
        panel.addView({ id: "a", title: "PROBLEMS", content: null });
        panel.addView({ id: "b", title: "OUTPUT", content: null });
        panel.setActiveView("b");
        panel.localPosition = new Offset(0, 0);
        panel.layout(BoxConstraints.tight(new Size(40, 8)));

        const state = panel.inspectState();
        expect(state.activeId).toBe("b");
        expect(state.tabRow).toBe(0);
        expect(state.tabs).toEqual([
            { id: "a", title: "PROBLEMS", badge: null, active: false, x: 1, width: 10, centerX: 6 },
            { id: "b", title: "OUTPUT", badge: null, active: true, x: 11, width: 8, centerX: 15 },
        ]);
    });

    it("offsets tab x by the panel's global position", () => {
        const panel = new PanelContainerElement();
        panel.addView({ id: "a", title: "PROBLEMS", content: null });
        panel.localPosition = new Offset(30, 12);
        panel.layout(BoxConstraints.tight(new Size(40, 8)));

        const state = panel.inspectState();
        expect(state.tabRow).toBe(12);
        expect((state.tabs as { x: number }[])[0].x).toBe(31);
    });

    it("reports the close button's hit box, offset by the panel's global position", () => {
        const panel = new PanelContainerElement();
        panel.addView({ id: "a", title: "PROBLEMS", content: null });
        panel.localPosition = new Offset(30, 12);
        panel.layout(BoxConstraints.tight(new Size(40, 8)));

        // A scenario clicks exactly these coordinates instead of recomputing them.
        expect(panel.inspectState().close).toEqual({ x: 67, width: 3, centerX: 68 });
    });

    it("reports no close button on a panel narrower than the button", () => {
        const panel = new PanelContainerElement();
        panel.addView({ id: "a", title: "P", content: null });
        panel.localPosition = new Offset(0, 0);
        panel.layout(BoxConstraints.tight(new Size(2, 4)));

        expect(panel.inspectState().close).toBeNull();
    });
});
