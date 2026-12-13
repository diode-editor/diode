import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { EditorGroupsServiceDIToken } from "../services/editor/common/editorGroupsService.ts";
import { LayoutServiceDIToken } from "../services/layout/browser/layoutService.ts";

import { EditorPartComponentDIToken } from "./parts/editor/editorPartComponent.ts";

// The Debug Console takes focus synchronously; Problems and Output fill their tab lazily.
const TOGGLE_REPL = "workbench.debug.action.toggleRepl";

/** Window and tab commands that vim calls on `Ctrl+W …` and the tab ex commands (#1387). */
describe("Workbench — window and tab commands", () => {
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

    function openThree(): void {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.workbench.openFile(ws.path("beta.txt"));
        h.workbench.openFile(ws.path("gamma.txt"));
    }

    /** Tab labels in the order the first row with all of them shows them. */
    function tabOrderOnScreen(): string[] {
        h.testApp.render();
        const names = ["alpha.txt", "beta.txt", "gamma.txt"];
        const row = h.testApp.backend
            .screenToString()
            .split("\n")
            .find((line) => names.every((name) => line.includes(name)));
        expect(row).toBeDefined();
        return [...names].sort((a, b) => row!.indexOf(a) - row!.indexOf(b));
    }

    function activeTabName(): string {
        return groups().activeGroup.activePane!.uri.path.split("/").pop()!;
    }

    describe("navigateLeft/Right/Up/Down", () => {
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

        it("right with the secondary side bar hidden and up from the editor do nothing", () => {
            h.workbench.openFile(ws.path("alpha.txt"));

            h.commands.execute("workbench.action.navigateRight");
            h.commands.execute("workbench.action.navigateUp");

            expect(focusIsIn(0)).toBe(true);
        });

        it("in the palette under upstream titles", () => {
            expect(h.commands.getTitle("workbench.action.navigateLeft")).toBe("View: Navigate to the View on the Left");
            expect(h.commands.getTitle("workbench.action.navigateRight")).toBe(
                "View: Navigate to the View on the Right",
            );
            expect(h.commands.getTitle("workbench.action.navigateUp")).toBe("View: Navigate to the View Above");
            expect(h.commands.getTitle("workbench.action.navigateDown")).toBe("View: Navigate to the View Below");
        });
    });

    it("splitEditorOrthogonal puts the new group below", () => {
        h.workbench.openFile(ws.path("alpha.txt"));

        h.commands.execute("workbench.action.splitEditorOrthogonal");
        h.testApp.render();

        const [top, bottom] = groups().groups;
        expect(groups().groups).toHaveLength(2);
        expect(bottom.activePane!.view.globalPosition.y).toBeGreaterThan(top.activePane!.view.globalPosition.y);
        expect(bottom.activePane!.view.globalPosition.x).toBe(top.activePane!.view.globalPosition.x);
        expect(focusIsIn(1)).toBe(true);
    });

    describe("increase/decreaseViewWidth/Height", () => {
        function activeSize() {
            h.testApp.render();
            const { width, height } = groups().activeGroup.activePane!.view.layoutSize;
            return { width, height };
        }

        it("a single group takes the width from the sidebar and gives it back", () => {
            h.workbench.openFile(ws.path("alpha.txt"));
            const before = activeSize();

            h.commands.execute("workbench.action.increaseViewWidth");
            expect(activeSize().width).toBe(before.width + 3);

            h.commands.execute("workbench.action.decreaseViewWidth");
            expect(activeSize().width).toBe(before.width);
        });

        it("the height comes from the panel one row at a time", () => {
            h.workbench.openFile(ws.path("alpha.txt"));
            h.commands.execute("workbench.action.togglePanel");
            const before = activeSize();
            h.commands.execute("workbench.action.increaseViewHeight");
            expect(activeSize().height).toBe(before.height + 1);

            h.commands.execute("workbench.action.decreaseViewHeight");
            expect(activeSize().height).toBe(before.height);
        });

        it("with groups along the axis the active group grows at its neighbor's expense", () => {
            h.workbench.openFile(ws.path("alpha.txt"));
            h.commands.execute("workbench.action.splitEditorRight");
            const before = activeSize();
            const neighbor = groups().groups[0].activePane!.view;
            const neighborBefore = neighbor.layoutSize.width;

            h.commands.execute("workbench.action.decreaseViewWidth");

            expect(activeSize().width).toBe(before.width - 3);
            expect(neighbor.layoutSize.width).toBe(neighborBefore + 3);
        });

        it("across a row strip the width goes to the whole part", () => {
            h.workbench.openFile(ws.path("alpha.txt"));
            h.commands.execute("workbench.action.splitEditorDown");
            const before = activeSize();

            h.commands.execute("workbench.action.increaseViewWidth");

            expect(activeSize().width).toBe(before.width + 3);
            expect(groups().groups[0].activePane!.view.layoutSize.width).toBe(before.width + 3);
        });
    });

    describe("openEditorAtIndex and lastEditorInGroup", () => {
        it("a 0-based index activates that tab; out of range, fractional or missing changes nothing", () => {
            openThree();

            h.commands.execute("workbench.action.openEditorAtIndex", 1);
            expect(activeTabName()).toBe("beta.txt");
            expect(focusIsIn(0)).toBe(true);

            h.commands.execute("workbench.action.openEditorAtIndex", 5);
            h.commands.execute("workbench.action.openEditorAtIndex", 0.5);
            h.commands.execute("workbench.action.openEditorAtIndex", "0");
            h.commands.execute("workbench.action.openEditorAtIndex");
            expect(activeTabName()).toBe("beta.txt");
        });

        it("lastEditorInGroup activates the rightmost tab; an empty group is left alone", () => {
            openThree();
            h.commands.execute("workbench.action.openEditorAtIndex", 0);

            h.commands.execute("workbench.action.lastEditorInGroup");
            expect(activeTabName()).toBe("gamma.txt");

            h.commands.execute("workbench.action.closeAllEditors");
            expect(() => h.commands.execute("workbench.action.lastEditorInGroup")).not.toThrow();
            expect(groups().activeGroup.activePane).toBeNull();
        });

        it("lastEditorInGroup carries the upstream title", () => {
            expect(h.commands.getTitle("workbench.action.lastEditorInGroup")).toBe("View: Open Last Editor in Group");
        });
    });

    describe("moveActiveEditor", () => {
        it("by tab to a 1-based position moves the active tab on screen and keeps it active", () => {
            openThree();
            expect(tabOrderOnScreen()).toEqual(["alpha.txt", "beta.txt", "gamma.txt"]);

            h.commands.execute("moveActiveEditor", { to: "position", by: "tab", value: 1 });

            expect(tabOrderOnScreen()).toEqual(["gamma.txt", "alpha.txt", "beta.txt"]);
            expect(activeTabName()).toBe("gamma.txt");
        });

        it("by tab left/right by a step, first/last and center, clamped into the group; by defaults to tab", () => {
            openThree();

            h.commands.execute("moveActiveEditor", { to: "left" });
            expect(tabOrderOnScreen()).toEqual(["alpha.txt", "gamma.txt", "beta.txt"]);
            h.commands.execute("moveActiveEditor", { to: "left", by: "tab", value: 5 });
            expect(tabOrderOnScreen()).toEqual(["gamma.txt", "alpha.txt", "beta.txt"]);
            h.commands.execute("moveActiveEditor", { to: "right", value: 2 });
            expect(tabOrderOnScreen()).toEqual(["alpha.txt", "beta.txt", "gamma.txt"]);
            h.commands.execute("moveActiveEditor", { to: "first" });
            expect(tabOrderOnScreen()).toEqual(["gamma.txt", "alpha.txt", "beta.txt"]);
            h.commands.execute("moveActiveEditor", { to: "last" });
            expect(tabOrderOnScreen()).toEqual(["alpha.txt", "beta.txt", "gamma.txt"]);
            h.commands.execute("moveActiveEditor", { to: "center" });
            expect(tabOrderOnScreen()).toEqual(["alpha.txt", "gamma.txt", "beta.txt"]);
            h.commands.execute("moveActiveEditor", { to: "right" });
            expect(tabOrderOnScreen()).toEqual(["alpha.txt", "beta.txt", "gamma.txt"]);
            expect(activeTabName()).toBe("gamma.txt");
        });

        it("without `to`, with an unknown `by` or in an empty group it does nothing", () => {
            h.commands.execute("moveActiveEditor", { to: "first" });
            openThree();

            h.commands.execute("moveActiveEditor");
            h.commands.execute("moveActiveEditor", { by: "tab", value: 1 });
            h.commands.execute("moveActiveEditor", { to: "first", by: "window" });
            h.commands.execute("moveActiveEditor", { to: "nowhere" });

            expect(tabOrderOnScreen()).toEqual(["alpha.txt", "beta.txt", "gamma.txt"]);
            expect(groups().groups).toHaveLength(1);
        });

        it("by group right from a single group opens a group to the right and moves the tab there", () => {
            openThree();

            h.commands.execute("moveActiveEditor", { to: "right", by: "group" });

            const [left, right] = groups().groups;
            expect(groups().groups).toHaveLength(2);
            expect(left.editorCount).toBe(2);
            expect(right.activePane!.uri.path).toMatch(/gamma\.txt$/);
            expect(focusIsIn(1)).toBe(true);
            expect(h.container.get(EditorPartComponentDIToken).orientation).toBe("columns");
        });

        it("by group down from a single group turns the strip into rows", () => {
            openThree();

            h.commands.execute("moveActiveEditor", { to: "down", by: "group" });

            expect(groups().groups).toHaveLength(2);
            expect(h.container.get(EditorPartComponentDIToken).orientation).toBe("rows");
        });

        it("by group across a laid out strip is refused", () => {
            openThree();
            h.commands.execute("moveActiveEditor", { to: "right", by: "group" });

            h.commands.execute("moveActiveEditor", { to: "up", by: "group" });

            expect(groups().groups).toHaveLength(2);
            expect(groups().groups[1].editorCount).toBe(1);
        });

        it("by group left/first/position/previous into existing groups, and next past the edge adds one", () => {
            openThree();
            h.commands.execute("moveActiveEditor", { to: "next", by: "group" });
            h.commands.execute("workbench.action.focusFirstEditorGroup");
            h.commands.execute("moveActiveEditor", { to: "next", by: "group" });
            const [first, second] = groups().groups;
            expect(second.editorCount).toBe(2);

            h.commands.execute("moveActiveEditor", { to: "left", by: "group" });
            expect(first.editorCount).toBe(2);
            expect(groups().activeGroup).toBe(first);

            h.commands.execute("workbench.action.focusSecondEditorGroup");
            h.commands.execute("moveActiveEditor", { to: "position", by: "group", value: 1 });
            expect(groups().groups).toEqual([first]);
            expect(first.editorCount).toBe(3);

            h.commands.execute("moveActiveEditor", { to: "next", by: "group" });
            const third = groups().groups[1];
            h.commands.execute("moveActiveEditor", { to: "previous", by: "group" });
            expect(groups().groups).toEqual([first]);
            expect(third.editorCount).toBe(0);

            h.commands.execute("moveActiveEditor", { to: "previous", by: "group" });
            expect(groups().groups[1]).toBe(first);
            expect(groups().groups[0].editorCount).toBe(1);
        });

        it("by group into its own group (first, center of two) keeps the tab and focuses the group", () => {
            openThree();
            h.commands.execute("moveActiveEditor", { to: "right", by: "group" });
            h.commands.execute("workbench.action.focusFirstEditorGroup");

            h.commands.execute("moveActiveEditor", { to: "first", by: "group" });
            h.commands.execute("moveActiveEditor", { to: "center", by: "group" });

            expect(groups().groups[0].editorCount).toBe(2);
            expect(focusIsIn(0)).toBe(true);

            h.commands.execute("moveActiveEditor", { to: "last", by: "group" });
            expect(groups().groups[1].editorCount).toBe(2);
            expect(focusIsIn(1)).toBe(true);
        });

        it("by group to a missing position does nothing", () => {
            openThree();

            h.commands.execute("moveActiveEditor", { to: "position", by: "group", value: 3 });
            h.commands.execute("moveActiveEditor", { to: "center", by: "group" });

            expect(groups().groups).toHaveLength(1);
            expect(groups().groups[0].editorCount).toBe(3);
        });
    });
});
