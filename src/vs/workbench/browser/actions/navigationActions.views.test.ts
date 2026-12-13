import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../TestUtils/TempWorkspace.ts";
import { EditorGroupsServiceDIToken } from "../../services/editor/common/editorGroupsService.ts";
import { LayoutServiceDIToken } from "../../services/layout/browser/layoutService.ts";

// The Debug Console takes focus synchronously; Problems and Output fill their tab lazily.
const TOGGLE_REPL = "workbench.debug.action.toggleRepl";

/** vim `Ctrl+W h/j/k/l` (#1387): between groups and into the neighbor parts. */
describe("navigateLeft/Right/Up/Down", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-window-commands-",
            files: { "alpha.txt": "alpha", "beta.txt": "beta", "gamma.txt": "gamma" },
        });
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(140, 40) });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function groups() {
        return h.container.get(EditorGroupsServiceDIToken);
    }

    function focusedPart() {
        return h.container.get(LayoutServiceDIToken).getFocusedPart();
    }

    /** The keyboard is in the group's active editor view. */
    function focusIsIn(groupIndex: number): boolean {
        const view = groups().groups[groupIndex].activePane!.view;
        return h.testApp.focusedElement?.getAncestorPath().includes(view) ?? false;
    }

    it("from the right group to the left one, past the strip's edge into the Explorer and back", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditorRight");
        expect(focusIsIn(1)).toBe(true);

        h.commands.execute("workbench.action.navigateLeft");
        expect(groups().activeGroup).toBe(groups().groups[0]);
        expect(focusIsIn(0)).toBe(true);

        h.commands.execute("workbench.action.navigateLeft");
        expect(focusedPart()).toBe("sidebar");
        expect(h.testApp.focusedElement?.getAncestorPath().some((el) => el.id === "explorer")).toBe(true);

        // Nothing lies between the active (left) group and the sidebar: focus returns to it.
        h.commands.execute("workbench.action.navigateRight");
        expect(focusIsIn(0)).toBe(true);
    });

    it("into the editor from the sidebar past a group in between lands on the first group", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditorRight");
        h.commands.execute("workbench.view.explorer");
        expect(focusedPart()).toBe("sidebar");

        h.commands.execute("workbench.action.navigateRight");

        expect(groups().activeGroup).toBe(groups().groups[0]);
        expect(focusIsIn(0)).toBe(true);
    });

    it("down into a visible panel and up again; with the panel hidden nothing moves", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.navigateDown");
        expect(focusIsIn(0)).toBe(true);

        h.commands.execute(TOGGLE_REPL);
        h.commands.execute("workbench.action.focusActiveEditorGroup");
        expect(focusIsIn(0)).toBe(true);
        h.commands.execute("workbench.action.navigateDown");
        expect(focusedPart()).toBe("panel");

        h.commands.execute("workbench.action.navigateUp");
        expect(focusIsIn(0)).toBe(true);
    });

    it("up from the panel into a row strip lands on the last group when the active one is not next to it", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditorDown");
        h.commands.execute("workbench.action.focusFirstEditorGroup");
        h.commands.execute(TOGGLE_REPL);
        expect(focusedPart()).toBe("panel");
        expect(groups().activeGroup).toBe(groups().groups[0]);

        h.commands.execute("workbench.action.navigateUp");

        expect(focusIsIn(1)).toBe(true);
    });

    it("down from the upper group of a row strip goes to the lower group before the panel", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditorDown");
        h.commands.execute(TOGGLE_REPL);
        h.commands.execute("workbench.action.focusFirstEditorGroup");

        h.commands.execute("workbench.action.navigateDown");
        expect(focusIsIn(1)).toBe(true);

        h.commands.execute("workbench.action.navigateDown");
        expect(focusedPart()).toBe("panel");
    });

    it("up from the panel under a column strip lands on the active group, not on the last one", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditorRight");
        h.commands.execute("workbench.action.focusFirstEditorGroup");
        h.commands.execute(TOGGLE_REPL);
        expect(focusedPart()).toBe("panel");

        h.commands.execute("workbench.action.navigateUp");

        expect(focusIsIn(0)).toBe(true);
    });

    it("right into a visible secondary side bar and left back into the editor", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute(TOGGLE_REPL);
        h.commands.execute("workbench.action.movePanelToSecondarySideBar");
        h.commands.execute("workbench.action.focusActiveEditorGroup");
        expect(focusIsIn(0)).toBe(true);

        h.commands.execute("workbench.action.navigateRight");
        expect(focusedPart()).toBe("auxiliarybar");

        h.commands.execute("workbench.action.navigateLeft");
        expect(focusIsIn(0)).toBe(true);
    });

    it("right into an empty secondary side bar leaves the keyboard in the editor", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.toggleAuxiliaryBar");
        h.commands.execute("workbench.action.focusActiveEditorGroup");

        h.commands.execute("workbench.action.navigateRight");

        expect(focusIsIn(0)).toBe(true);
    });

    it("right with the secondary side bar hidden and up from the editor do nothing", () => {
        h.workbench.openFile(ws.path("alpha.txt"));

        h.commands.execute("workbench.action.navigateRight");
        h.commands.execute("workbench.action.navigateUp");

        expect(focusIsIn(0)).toBe(true);
    });

    it("in the palette under upstream titles", () => {
        expect(h.commands.getTitle("workbench.action.navigateLeft")).toBe("View: Navigate to the View on the Left");
        expect(h.commands.getTitle("workbench.action.navigateRight")).toBe("View: Navigate to the View on the Right");
        expect(h.commands.getTitle("workbench.action.navigateUp")).toBe("View: Navigate to the View Above");
        expect(h.commands.getTitle("workbench.action.navigateDown")).toBe("View: Navigate to the View Below");
    });
});
