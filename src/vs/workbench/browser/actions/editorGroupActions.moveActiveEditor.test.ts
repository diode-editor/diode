import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../TestUtils/TempWorkspace.ts";
import { EditorGroupsServiceDIToken } from "../../services/editor/common/editorGroupsService.ts";
import { EditorPartComponentDIToken } from "../parts/editor/editorPartComponent.ts";

/** vim `:tabm N` and `Ctrl+W s` (#1387). */
describe("moveActiveEditor and splitEditorOrthogonal", () => {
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

    it("splitEditorOrthogonal puts the new group below", () => {
        h.workbench.openFile(ws.path("alpha.txt"));

        h.commands.execute("workbench.action.splitEditorOrthogonal");
        h.testApp.render();

        const [top, bottom] = groups().groups;
        expect(groups().groups).toHaveLength(2);
        expect(bottom.activePane!.view.globalPosition.y).toBeGreaterThan(top.activePane!.view.globalPosition.y);
        expect(bottom.activePane!.view.globalPosition.x).toBe(top.activePane!.view.globalPosition.x);
        expect(focusIsIn(1)).toBe(true);
        expect(h.container.get(EditorPartComponentDIToken).orientation).toBe("rows");
    });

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
        h.commands.execute("moveActiveEditor", null);
        h.commands.execute("moveActiveEditor", "first");
        h.commands.execute("moveActiveEditor", { by: "tab", value: 1 });
        h.commands.execute("moveActiveEditor", { to: "right", by: "window" });
        h.commands.execute("moveActiveEditor", { to: "nowhere" });
        h.commands.execute("moveActiveEditor", { to: "nowhere", by: "group" });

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
        expect(groups().groups[1].editorCount).toBe(1);
        expect(h.container.get(EditorPartComponentDIToken).orientation).toBe("rows");
    });

    it("by group up from a single group puts a new group above", () => {
        openThree();

        h.commands.execute("moveActiveEditor", { to: "up", by: "group" });

        expect(groups().groups.map((group) => group.editorCount)).toEqual([1, 2]);
        expect(h.container.get(EditorPartComponentDIToken).orientation).toBe("rows");
        expect(focusIsIn(0)).toBe(true);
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
        expect(groups().groups.map((group) => group.editorCount)).toEqual([2, 1]);
        h.commands.execute("moveActiveEditor", { to: "center", by: "group" });
        expect(groups().groups.map((group) => group.editorCount)).toEqual([2, 1]);
        expect(focusIsIn(0)).toBe(true);

        h.commands.execute("moveActiveEditor", { to: "last", by: "group" });
        expect(groups().groups.map((group) => group.editorCount)).toEqual([1, 2]);
        expect(focusIsIn(1)).toBe(true);

        h.commands.execute("moveActiveEditor", { to: "first", by: "group" });
        expect(groups().groups.map((group) => group.editorCount)).toEqual([2, 1]);
        expect(focusIsIn(0)).toBe(true);
    });

    it("by group to the center of two groups goes to the first one", () => {
        openThree();
        h.commands.execute("moveActiveEditor", { to: "right", by: "group" });
        h.commands.execute("workbench.action.focusFirstEditorGroup");
        h.commands.execute("moveActiveEditor", { to: "right", by: "group" });
        expect(groups().groups.map((group) => group.editorCount)).toEqual([1, 2]);

        h.commands.execute("moveActiveEditor", { to: "center", by: "group", value: 2 });

        expect(groups().groups.map((group) => group.editorCount)).toEqual([2, 1]);
        expect(focusIsIn(0)).toBe(true);
    });

    it("by group to a missing position does nothing", () => {
        openThree();

        h.commands.execute("moveActiveEditor", { to: "position", by: "group", value: 3 });
        h.commands.execute("moveActiveEditor", { to: "center", by: "group" });

        expect(groups().groups).toHaveLength(1);
        expect(groups().groups[0].editorCount).toBe(3);
    });
});
