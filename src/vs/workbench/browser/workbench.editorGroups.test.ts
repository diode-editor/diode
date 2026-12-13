import * as fs from "node:fs";

import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { ContextKeyServiceDIToken } from "../../platform/contextkey/common/contextKeyService.ts";
import { FindComponentDIToken } from "../contrib/find/browser/findComponent.ts";
import { DialogServiceDIToken } from "../services/dialogs/browser/dialogService.ts";
import { EditorServiceDIToken } from "../services/editor/common/editorService.ts";

import { EditorPartComponentDIToken } from "./parts/editor/editorPartComponent.ts";
import { WorkbenchContextKeysDIToken } from "./workbenchContextKeys.ts";

describe("Workbench — editor groups (splits)", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    const MANY_LINES = Array.from({ length: 60 }, (_, i) => `line-${i}`).join("\n");

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-editor-groups-",
            files: { "alpha.txt": MANY_LINES, "beta.txt": "beta", "gamma.txt": "gamma" },
        });
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(120, 40) });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function service() {
        return h.container.get(EditorServiceDIToken);
    }

    it("US-1: split duplicates the active tab with its cursor and scroll, focus goes to the new group", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        const source = service().getActiveEditor()!;
        source.viewState.goToPosition(40, 3);
        const sourceScroll = source.viewState.scrollTop;
        expect(sourceScroll).toBeGreaterThan(0);

        h.commands.execute("workbench.action.splitEditor");

        const groups = service().editorGroups.groups;
        expect(groups.length).toBe(2);
        expect(service().editorGroups.activeGroup === groups[1]).toBe(true);
        const left = groups[0].activePane;
        const right = groups[1].activePane;
        expect(left?.uri.toString()).toBe(right?.uri.toString());
        const copy = service().getActiveEditor()!;
        expect(copy === source).toBe(false);
        expect(copy.model === source.model).toBe(true);
        expect(copy.viewState.selections[0].active).toEqual({ line: 40, character: 3 });
        expect(copy.viewState.scrollTop).toBe(sourceScroll);
        const focused = h.testApp.focusedElement;
        expect(focused).not.toBeNull();
        expect(focused!.getAncestorPath().includes(right!.view)).toBe(true);
    });

    it("US-2: splitting an empty area is a no-op without errors", () => {
        h.commands.execute("workbench.action.splitEditor");
        expect(service().editorGroups.groups.length).toBe(1);
    });

    it("US-8: no room — the split is silently rejected, the strip is unchanged", () => {
        h.dispose();
        // 30 columns: 2 groups × 20 minimum do not fit.
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(30, 20) });
        h.workbench.openFile(ws.path("alpha.txt"));

        h.commands.execute("workbench.action.splitEditor");

        expect(service().editorGroups.groups.length).toBe(1);
    });

    it("US-9: group focus by number (First/Second commands)", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(2);

        h.commands.execute("workbench.action.focusFirstEditorGroup");
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(1);

        h.commands.execute("workbench.action.focusSecondEditorGroup");
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(2);
    });

    it("US-10: focus by direction; past the strip edge — no-op", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");

        h.commands.execute("workbench.action.focusLeftGroup");
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(1);
        h.commands.execute("workbench.action.focusLeftGroup");
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(1);

        h.commands.execute("workbench.action.focusRightGroup");
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(2);
        h.commands.execute("workbench.action.focusRightGroup");
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(2);
        h.commands.execute("workbench.action.focusAboveGroup");
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(2);
    });

    it("US-11: navigateEditorGroups cycles through the strip", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.commands.execute("workbench.action.focusFirstEditorGroup");

        h.commands.execute("workbench.action.navigateEditorGroups");
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(2);
        h.commands.execute("workbench.action.navigateEditorGroups");
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(1);
    });

    it("US-12: a group remembers its active tab and cursor across switches", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.workbench.openFile(ws.path("beta.txt"));
        expect(service().getActiveEditor()!.uri.path.endsWith("beta.txt")).toBe(true);

        h.commands.execute("workbench.action.focusFirstEditorGroup");
        const first = service().getActiveEditor()!;
        expect(first.uri.path.endsWith("alpha.txt")).toBe(true);
        first.viewState.goToPosition(25, 4);

        h.commands.execute("workbench.action.focusSecondEditorGroup");
        expect(service().getActiveEditor()!.uri.path.endsWith("beta.txt")).toBe(true);

        h.commands.execute("workbench.action.focusFirstEditorGroup");
        const back = service().getActiveEditor()!;
        expect(back.uri.path.endsWith("alpha.txt")).toBe(true);
        expect(back.viewState.selections[0].active).toEqual({ line: 25, character: 4 });
    });

    it("US-13: Ctrl+Tab cycles tabs WITHIN the group, the other group does not take part", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.workbench.openFile(ws.path("beta.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.workbench.openFile(ws.path("gamma.txt"));

        const groups = service().editorGroups.groups;
        expect(groups[0].editorCount).toBe(2);
        expect(groups[1].editorCount).toBe(2);

        h.commands.execute("workbench.action.focusFirstEditorGroup");
        service().editorGroups.activeGroup.cycleMru(1);
        service().editorGroups.activeGroup.endMruCycle();

        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(1);
        expect(service().getActiveEditor()!.uri.path.endsWith("alpha.txt")).toBe(true);
        expect(groups[1].activePane!.uri.path.endsWith("gamma.txt")).toBe(true);
    });

    it("US-14: focus inside a group subtree makes it active (mouse click)", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        const groups = service().editorGroups.groups;
        expect(service().editorGroups.activeGroup === groups[1]).toBe(true);

        groups[0].activePane!.focusEditor();

        expect(service().editorGroups.activeGroup === groups[0]).toBe(true);
    });

    it("US-16 mechanics: closing the last tab collapses the group, focus goes to the neighbor", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        expect(service().editorGroups.groups.length).toBe(2);

        h.commands.execute("workbench.action.closeActiveEditor");

        expect(service().editorGroups.groups.length).toBe(1);
        expect(service().editorGroups.activeGroup === service().editorGroups.groups[0]).toBe(true);
        expect(service().getActiveEditor()!.uri.path.endsWith("alpha.txt")).toBe(true);
        const focused = h.testApp.focusedElement;
        expect(focused).not.toBeNull();
    });

    it("US-30: tab dedup is per group (shared model, two tabs)", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        const groups = service().editorGroups.groups;

        h.workbench.openFile(ws.path("alpha.txt"));
        expect(groups[1].editorCount).toBe(1);

        const left = groups[0].getPanes()[0];
        const right = groups[1].getPanes()[0];
        expect(left !== right).toBe(true);
        expect((left as { model?: unknown }).model === (right as { model?: unknown }).model).toBe(true);
    });

    it("US-4: a new empty group is focusable and accepts opening a file", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.newGroupRight");

        const groups = service().editorGroups.groups;
        expect(groups.length).toBe(2);
        expect(groups[1].editorCount).toBe(0);
        expect(service().editorGroups.activeGroup === groups[1]).toBe(true);
        expect(h.testApp.focusedElement).not.toBeNull();

        h.workbench.openFile(ws.path("beta.txt"));
        expect(groups[1].editorCount).toBe(1);
        expect(groups[1].activePane!.uri.path.endsWith("beta.txt")).toBe(true);
    });

    it("US-47: last tab of the last group — one empty group remains", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.closeActiveEditor");

        expect(service().editorGroups.groups.length).toBe(1);
        expect(service().editorGroups.groups[0].editorCount).toBe(0);
    });

    it("a directional split across the axis: a single group changes axis, a laid-out strip does not", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        const part = h.container.get(EditorPartComponentDIToken);
        h.commands.execute("workbench.action.splitEditorDown");
        expect(service().editorGroups.groups.length).toBe(2);
        // The axis is not a side effect of the split: it decides where the next group goes
        // and which cross-axis split is refused.
        expect(part.orientation).toBe("rows");

        h.commands.execute("workbench.action.splitEditorRight");
        expect(service().editorGroups.groups.length).toBe(2);
        expect(part.orientation).toBe("rows");
    });

    it("an addressed split activates another group's tab but does not move focus", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        const first = service().editorGroups.activeGroup;
        h.commands.execute("workbench.action.splitEditorDown");
        const second = service().editorGroups.activeGroup;
        expect(second.id).not.toBe(first.id);

        // The cross-axis split is refused, yet the tab is activated: this shows that a right
        // click on another group's tab does not steal focus.
        h.commands.execute("workbench.action.splitEditorRight", first.id, 0);

        expect(service().editorGroups.groups.length).toBe(2);
        expect(service().editorGroups.activeGroup.id).toBe(first.id);
        const focused = h.testApp.focusedElement;
        expect(focused).not.toBeNull();
        expect(focused!.getAncestorPath().includes(second.activePane!.view)).toBe(true);
    });

    it("Split Right on a single group sets the axis to columns", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        const part = h.container.get(EditorPartComponentDIToken);

        h.commands.execute("workbench.action.splitEditorRight");

        expect(service().editorGroups.groups.length).toBe(2);
        expect(part.orientation).toBe("columns");
    });

    it("a repeated dispose of the group service subscriptions is a no-op, other listeners stay alive", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        let activeFired = 0;
        let groupsFired = 0;
        const activeFirst = service().editorGroups.onDidActiveGroupChange(() => {});
        service().editorGroups.onDidActiveGroupChange(() => activeFired++);
        const groupsFirst = service().editorGroups.onDidGroupsChange(() => {});
        service().editorGroups.onDidGroupsChange(() => groupsFired++);

        activeFirst.dispose();
        activeFirst.dispose(); // indexOf === -1: the second listener stays
        groupsFirst.dispose();
        groupsFirst.dispose();

        h.commands.execute("workbench.action.splitEditor");
        expect(groupsFired).toBeGreaterThan(0);
        expect(activeFired).toBeGreaterThan(0);
    });

    it("rows: the sash lies on the two frame lines — the lower group's tab label is reachable by mouse", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditorDown");
        h.testApp.render();

        // The boundary is the upper group's bottom frame line and the lower group's tab tops (its frame's
        // top): the 2-row sash covers exactly those, so the tabs' label row right below stays clickable.
        const top = h.testApp.querySelector("#editorGroup-1")!;
        const bottom = h.testApp.querySelector("#editorGroup-2")!;
        const tabStrip = bottom.querySelector("EditorTabStripElement")!;
        const x = tabStrip.globalPosition.x + 2;
        const upperBottomLine = top.globalPosition.y + top.layoutSize.height - 1;
        expect(tabStrip.globalPosition.y).toBe(upperBottomLine + 1);
        expect(h.testApp.root.elementFromPoint(new Point(x, upperBottomLine))?.constructor.name).toBe("SashElement");
        expect(h.testApp.root.elementFromPoint(new Point(x, tabStrip.globalPosition.y))?.constructor.name).toBe(
            "SashElement",
        );
        const point = new Point(x, tabStrip.globalPosition.y + 1);
        let hit = h.testApp.root.elementFromPoint(point);
        expect(hit?.constructor.name).not.toBe("SashElement");
        while (hit !== null && hit !== tabStrip) hit = hit.getParent();
        expect(hit === tabStrip).toBe(true);
    });

    it("US-15: moving a tab to the neighbor group — focus travels with the tab", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.workbench.openFile(ws.path("beta.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.commands.execute("workbench.action.focusFirstEditorGroup");
        const groups = service().editorGroups.groups;
        expect(groups[0].activePane!.uri.path.endsWith("beta.txt")).toBe(true);

        h.commands.execute("workbench.action.moveEditorToNextGroup");

        expect(groups[0].editorCount).toBe(1);
        expect(groups[1].editorCount).toBe(1);
        expect(service().editorGroups.activeGroup === groups[1]).toBe(true);
        expect(service().getActiveEditor()!.uri.path.endsWith("beta.txt")).toBe(true);
    });

    it("US-50: moving with a single group creates a neighbor", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.workbench.openFile(ws.path("beta.txt"));

        h.commands.execute("workbench.action.moveEditorToNextGroup");

        const groups = service().editorGroups.groups;
        expect(groups.length).toBe(2);
        expect(groups[0].editorCount).toBe(1);
        expect(groups[1].editorCount).toBe(1);
        expect(groups[1].activePane!.uri.path.endsWith("beta.txt")).toBe(true);
    });

    it("US-16: moving the last tab collapses the source group", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        // beta, not alpha: moving alpha would merge it with its copy in group 2.
        h.commands.execute("workbench.action.focusFirstEditorGroup");
        h.workbench.openFile(ws.path("beta.txt"));

        h.commands.execute("workbench.action.moveEditorToNextGroup");

        h.commands.execute("workbench.action.focusFirstEditorGroup");
        h.commands.execute("workbench.action.moveEditorToNextGroup");

        expect(service().editorGroups.groups.length).toBe(1);
        expect(service().editorGroups.groups[0].editorCount).toBe(2);
    });

    it("US-17: copying a tab to the neighbor group — shared model", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.newGroupRight");
        h.commands.execute("workbench.action.focusFirstEditorGroup");

        h.commands.execute("workbench.action.copyEditorToNextGroup");

        const groups = service().editorGroups.groups;
        expect(groups[0].editorCount).toBe(1);
        expect(groups[1].editorCount).toBe(1);
        const original = groups[0].getPanes()[0] as { model?: unknown };
        const copy = groups[1].getPanes()[0] as { model?: unknown };
        expect(copy !== original).toBe(true);
        expect(copy.model === original.model).toBe(true);
    });

    it("US-18: moving the active group along the strip", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.workbench.openFile(ws.path("beta.txt"));
        const movedGroup = service().editorGroups.activeGroup;
        expect(service().editorGroups.viewColumnOf(movedGroup)).toBe(2);

        h.commands.execute("workbench.action.moveActiveEditorGroupLeft");

        expect(service().editorGroups.viewColumnOf(movedGroup)).toBe(1);
        expect(service().editorGroups.activeGroup === movedGroup).toBe(true);
        h.commands.execute("workbench.action.moveActiveEditorGroupLeft");
        expect(service().editorGroups.viewColumnOf(movedGroup)).toBe(1);
    });

    it("US-21: joinAllGroups merges everything into one, duplicates collapse, the active tab survives", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.workbench.openFile(ws.path("beta.txt"));

        h.commands.execute("workbench.action.joinAllGroups");

        const groups = service().editorGroups.groups;
        expect(groups.length).toBe(1);
        expect(groups[0].editorCount).toBe(2);
        expect(service().getActiveEditor()!.uri.path.endsWith("beta.txt")).toBe(true);
    });

    it("US-19: the axis toggle keeps groups and their content", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");

        h.commands.execute("workbench.action.toggleEditorGroupLayout");
        h.testApp.render();

        const groups = service().editorGroups.groups;
        expect(groups.length).toBe(2);
        const top = groups[0].activePane!.view;
        const bottom = groups[1].activePane!.view;
        expect(top.globalPosition.y).toBeLessThan(bottom.globalPosition.y);
        expect(top.globalPosition.x).toBe(bottom.globalPosition.x);
    });

    it("US-24: maximizing the active group hides the others and is undone by the toggle", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.testApp.render();

        h.commands.execute("workbench.action.toggleMaximizeEditorGroup");
        h.testApp.render();

        const groups = service().editorGroups.groups;
        const leftView = groups[0].activePane!.view;
        const rightView = groups[1].activePane!.view;
        const part = h.testApp.querySelector("EditorPartElement")!;
        expect(h.testApp.querySelector(`#editorGroup-${String(groups[1].id)}`)!.layoutSize.width).toBe(
            part.layoutSize.width,
        );
        // The group frames itself: the editor is the whole part minus the frame's two side lines.
        expect(rightView.layoutSize.width).toBe(part.layoutSize.width - 2);
        expect(leftView.getAncestorPath().some((el) => el.hidden)).toBe(true);

        h.commands.execute("workbench.action.toggleMaximizeEditorGroup");
        h.testApp.render();
        expect(leftView.getAncestorPath().every((el) => !el.hidden)).toBe(true);
    });

    it("US-23: resize commands change the active group's share and reset", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.testApp.render();
        const groups = service().editorGroups.groups;
        const before = groups[1].activePane!.view.layoutSize.width;

        h.commands.execute("workbench.action.increaseViewWidth");
        h.testApp.render();
        expect(groups[1].activePane!.view.layoutSize.width).toBe(before + 3);

        h.commands.execute("workbench.action.evenEditorWidths");
        h.testApp.render();
        expect(Math.abs(groups[1].activePane!.view.layoutSize.width - before)).toBeLessThanOrEqual(1);
    });

    it("US-5 mechanics: opening beside creates/reuses the neighbor group", () => {
        h.workbench.openFile(ws.path("alpha.txt"));

        void service().openUri(service().getActiveEditor()!.uri, { group: "beside" });
        expect(service().editorGroups.groups.length).toBe(2);
        expect(service().editorGroups.activeGroup === service().editorGroups.groups[1]).toBe(true);

        h.commands.execute("workbench.action.focusFirstEditorGroup");
        service().openFile(ws.path("beta.txt"), { group: "beside" });
        expect(service().editorGroups.groups.length).toBe(2);
        expect(service().editorGroups.groups[1].editorCount).toBe(2);
    });

    it("US-48: Close All Editors in Group — dialog for the modified one, after the answer the group collapses", async () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.workbench.openFile(ws.path("gamma.txt"));
        const groups = service().editorGroups.groups;
        const alphaPane = groups[1].getPanes()[0];
        (alphaPane as { viewState: { type(t: string): unknown } }).viewState.type("dirty!");
        expect(alphaPane.isModified).toBe(true);

        h.commands.execute("workbench.action.closeEditorsInGroup");
        await new Promise((resolve) => setTimeout(resolve, 0));

        // alpha is also open in group 1, so it is not the document's last tab and closes without a dialog.
        const dialogs = h.container.get(DialogServiceDIToken);
        expect(dialogs.getOpenConfirmSaveDialog()).toBeNull();
        expect(service().editorGroups.groups.length).toBe(1);

        h.commands.execute("workbench.action.closeEditorsInGroup");
        await new Promise((resolve) => setTimeout(resolve, 0));
        const dialog = dialogs.getOpenConfirmSaveDialog();
        expect(dialog).not.toBeNull();
        dialog!.onDontSave?.();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(service().editorGroups.groups[0].editorCount).toBe(0);
        // Don't Save must really not save: without the disk check the save branch could be
        // made unconditional and the edit would reach the file against the answer.
        expect(fs.readFileSync(ws.path("alpha.txt"), "utf8")).toBe(MANY_LINES);
    });

    it("US-33: each group has its own find widget with an independent query; Escape is local", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.testApp.render();
        const find = h.container.get(FindComponentDIToken);
        const groups = service().editorGroups.groups;

        h.commands.execute("actions.find");
        const widgetB = find.widgetFor(groups[1].id)!;
        widgetB.setQuery("line");
        widgetB.onQueryChange?.("line");
        expect(find.isOpen(groups[1].id)).toBe(true);

        h.commands.execute("workbench.action.focusFirstEditorGroup");
        expect(find.isOpen(groups[1].id)).toBe(true);

        h.commands.execute("actions.find");
        const widgetA = find.widgetFor(groups[0].id)!;
        widgetA.setQuery("alpha-only");
        widgetA.onQueryChange?.("alpha-only");
        expect(find.isOpen(groups[0].id)).toBe(true);
        expect(widgetB.getQuery()).toBe("line");

        h.commands.execute("closeFindWidget");
        expect(find.isOpen(groups[0].id)).toBe(false);
        expect(find.isOpen(groups[1].id)).toBe(true);
    });

    it("collapsing a group takes away its find widget and session", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.testApp.render();
        const find = h.container.get(FindComponentDIToken);
        const collapsedGroup = service().editorGroups.activeGroup;

        h.commands.execute("actions.find");
        expect(find.isOpen(collapsedGroup.id)).toBe(true);

        service().editorGroups.activeGroup.closeTab(0);
        expect(service().editorGroups.groups.length).toBe(1);
        expect(find.widgetIfExists(collapsedGroup.id)).toBeNull();
    });

    it("US-35: the status bar follows the active group (Ln/Col from its editor)", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        service().getActiveEditor()!.viewState.goToPosition(20, 5);
        h.testApp.render();
        expect(h.testApp.backend.screenToString()).toContain("Ln 21, Col 6");

        h.commands.execute("workbench.action.focusFirstEditorGroup");
        service().getActiveEditor()!.viewState.goToPosition(2, 0);
        h.testApp.render();
        expect(h.testApp.backend.screenToString()).toContain("Ln 3, Col 1");

        h.commands.execute("workbench.action.focusSecondEditorGroup");
        h.testApp.render();
        expect(h.testApp.backend.screenToString()).toContain("Ln 21, Col 6");
    });

    it("US-37: diagnostic squiggles reach both views of the document", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        const groups = service().editorGroups.groups;
        const editors = service().getEditors();
        expect(editors.length).toBe(2);
        expect(service().editorGroups.groupOf(editors[0]) === groups[0]).toBe(true);
        expect(service().editorGroups.groupOf(editors[1]) === groups[1]).toBe(true);
    });

    it("focusActiveEditorGroup focuses the content of exactly the active group", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        const groups = service().editorGroups;
        const viewHook = groups.focusGroupContentHook;
        const focused: number[] = [];
        groups.focusGroupContentHook = (group) => {
            focused.push(groups.viewColumnOf(group));
            viewHook?.(group);
        };

        h.commands.execute("workbench.action.focusActiveEditorGroup");

        expect(focused).toEqual([2]);
    });

    it("US-38: focus in the panel does not change the active group; focusActiveEditorGroup returns to it", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        const active = service().editorGroups.activeGroup;

        h.commands.execute("workbench.action.togglePanel");
        h.testApp.render();
        expect(service().editorGroups.activeGroup === active).toBe(true);

        h.commands.execute("workbench.action.focusActiveEditorGroup");
        const focused = h.testApp.focusedElement;
        expect(focused).not.toBeNull();
        expect(focused!.getAncestorPath().includes(active.activePane!.view)).toBe(true);
    });

    it("US-40: a detached editor (Output) is not part of groups or ViewColumn", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        const detached = service().openDetached(
            service().getActiveEditor()!.uri.with({ scheme: "output", path: "test" }),
            "plaintext",
        );
        expect(service().editorGroups.groups.length).toBe(1);
        expect(service().editorGroups.groupOf(detached)).toBeNull();
        expect(service().editorGroups.activeGroup.getPanes().includes(detached)).toBe(false);
    });

    it("group context keys: multipleEditorGroups and activeEditorGroup*", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        const keys = h.container.get(ContextKeyServiceDIToken);
        h.container.get(WorkbenchContextKeysDIToken).update();
        expect(keys.evaluate("multipleEditorGroups")).toBe(false);
        expect(keys.evaluate("activeEditorGroupIndex == 1")).toBe(true);
        expect(keys.evaluate("activeEditorGroupLast")).toBe(true);

        h.commands.execute("workbench.action.splitEditor");
        h.container.get(WorkbenchContextKeysDIToken).update();
        expect(keys.evaluate("multipleEditorGroups")).toBe(true);
        expect(keys.evaluate("activeEditorGroupIndex == 2")).toBe(true);
        expect(keys.evaluate("activeEditorGroupLast")).toBe(true);
        expect(keys.evaluate("activeEditorGroupEmpty")).toBe(false);

        h.commands.execute("workbench.action.focusFirstEditorGroup");
        h.container.get(WorkbenchContextKeysDIToken).update();
        expect(keys.evaluate("activeEditorGroupIndex == 1")).toBe(true);
        expect(keys.evaluate("activeEditorGroupLast")).toBe(false);
    });

    it("groups share the strip equally after a split (frame layout)", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.testApp.render();

        const groups = service().editorGroups.groups;
        const leftView = groups[0].activePane!.view;
        const rightView = groups[1].activePane!.view;
        expect(leftView.globalPosition.x).toBeLessThan(rightView.globalPosition.x);
        expect(Math.abs(leftView.layoutSize.width - rightView.layoutSize.width)).toBeLessThanOrEqual(1);
    });

    it("US-3: Split Editor Left — a new group with a copy of the tab lands left of the source", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        const source = service().editorGroups.activeGroup;

        h.commands.execute("workbench.action.splitEditorLeft");

        expect(service().editorGroups.groups.length).toBe(2);
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(1);
        expect(service().editorGroups.viewColumnOf(source)).toBe(2);
        expect(service().getActiveEditor()!.uri.path.endsWith("alpha.txt")).toBe(true);
    });

    it("US-3: Split Editor Up — a single group changes axis, the copy goes on top", () => {
        h.workbench.openFile(ws.path("alpha.txt"));

        h.commands.execute("workbench.action.splitEditorUp");
        h.testApp.render();

        const groups = service().editorGroups.groups;
        expect(groups.length).toBe(2);
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(1);
        const top = groups[0].activePane!.view;
        const bottom = groups[1].activePane!.view;
        expect(top.globalPosition.y).toBeLessThan(bottom.globalPosition.y);
    });

    it("US-4: newGroup by direction — created along the axis, refused across a laid-out strip", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditorDown");

        h.commands.execute("workbench.action.newGroupBelow");
        expect(service().editorGroups.groups.length).toBe(3);
        expect(service().editorGroups.activeGroup.editorCount).toBe(0);

        h.commands.execute("workbench.action.newGroupAbove");
        expect(service().editorGroups.groups.length).toBe(4);

        h.commands.execute("workbench.action.newGroupLeft");
        expect(service().editorGroups.groups.length).toBe(4);
    });

    it("US-4: New Group Left in a column strip — an empty group on the left", () => {
        h.workbench.openFile(ws.path("alpha.txt"));

        h.commands.execute("workbench.action.newGroupLeft");

        const groups = service().editorGroups.groups;
        expect(groups.length).toBe(2);
        expect(service().editorGroups.activeGroup === groups[0]).toBe(true);
        expect(groups[0].editorCount).toBe(0);
        expect(groups[1].editorCount).toBe(1);
    });

    it("US-10: focusAbove/BelowGroup move through a row strip", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditorDown");
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(2);

        h.commands.execute("workbench.action.focusAboveGroup");
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(1);

        h.commands.execute("workbench.action.focusBelowGroup");
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(2);
    });

    it("US-9: focus by number past the strip edge — no-op (Ctrl+K 5 with two groups)", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");

        h.commands.execute("workbench.action.focusFifthEditorGroup");

        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(2);
    });

    it("focusGroup by id of a collapsed group — no-op (stale reference)", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        const dead = service().editorGroups.activeGroup;
        dead.closeTab(0);

        service().editorGroups.focusGroup(dead.id);

        expect(service().editorGroups.groups.length).toBe(1);
        expect(service().editorGroups.activeGroup === service().editorGroups.groups[0]).toBe(true);
    });

    it("splitting an untitled buffer: untitled is not duplicated, the new group is empty", () => {
        service().newUntitled();
        const untitledView = h.testApp.focusedElement;

        const group = service().splitActiveGroup();

        expect(group).not.toBeNull();
        expect(group!.editorCount).toBe(0);
        expect(service().editorGroups.activeGroup === group).toBe(true);
        expect(service().getActiveEditor()).toBeNull();

        h.commands.execute("workbench.action.focusFirstEditorGroup");
        expect(service().getActiveEditor()).not.toBeNull();
        const focusedBefore = h.testApp.focusedElement;
        const another = service().splitActiveGroup({ focus: false });
        expect(another).not.toBeNull();
        expect(h.testApp.focusedElement === focusedBefore).toBe(true);
        expect(untitledView).not.toBeNull();
    });

    it("US-8: narrow terminal — newGroup refused, move with a single group and beside fallback", () => {
        h.dispose();
        // 30 columns: 2 groups × 20 minimum do not fit.
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(30, 20) });
        h.workbench.openFile(ws.path("alpha.txt"));
        h.workbench.openFile(ws.path("beta.txt"));

        h.commands.execute("workbench.action.newGroupRight");
        expect(service().editorGroups.groups.length).toBe(1);

        h.commands.execute("workbench.action.moveEditorToNextGroup");
        expect(service().editorGroups.groups.length).toBe(1);
        expect(service().editorGroups.activeGroup.editorCount).toBe(2);

        service().openFile(ws.path("gamma.txt"), { group: "beside" });
        expect(service().editorGroups.groups.length).toBe(1);
        expect(service().getActiveEditor()!.uri.path.endsWith("gamma.txt")).toBe(true);
    });

    it("move/copy past the strip edge — no-op", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.workbench.openFile(ws.path("beta.txt"));

        h.commands.execute("workbench.action.moveEditorToNextGroup");
        expect(service().editorGroups.groups.length).toBe(2);
        expect(service().editorGroups.activeGroup.editorCount).toBe(2);

        h.commands.execute("workbench.action.copyEditorToNextGroup");
        expect(service().editorGroups.groups.length).toBe(2);
        expect(service().editorGroups.activeGroup.editorCount).toBe(2);
    });

    it("move from an empty group — no-op", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.newGroupRight");

        service().editorGroups.moveActiveEditorToGroup("previous");

        expect(service().editorGroups.groups.length).toBe(2);
        expect(service().editorGroups.groups[0].editorCount).toBe(1);
    });

    it("US-50 mirror: moving backwards with a single group creates a neighbor on the left", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.workbench.openFile(ws.path("beta.txt"));

        h.commands.execute("workbench.action.moveEditorToPreviousGroup");

        const groups = service().editorGroups.groups;
        expect(groups.length).toBe(2);
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(1);
        expect(service().editorGroups.activeGroup.activePane!.uri.path.endsWith("beta.txt")).toBe(true);
        expect(groups[1].editorCount).toBe(1);
    });

    it("US-17 mirror: copy to the previous group; resource already there — just activate", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");

        h.commands.execute("workbench.action.copyEditorToPreviousGroup");

        const groups = service().editorGroups.groups;
        expect(groups[0].editorCount).toBe(1);
        expect(service().editorGroups.activeGroup === groups[0]).toBe(true);
        expect(service().getActiveEditor()!.uri.path.endsWith("alpha.txt")).toBe(true);
    });

    it("an untitled buffer is not copied (no shared file)", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        service().newUntitled();

        h.commands.execute("workbench.action.copyEditorToPreviousGroup");

        expect(service().editorGroups.groups[0].editorCount).toBe(1);
        expect(service().editorGroups.activeGroup === service().editorGroups.groups[1]).toBe(true);
    });

    it("US-18 mirror: moving the group right; at the edge — no-op", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.commands.execute("workbench.action.focusFirstEditorGroup");
        const moved = service().editorGroups.activeGroup;

        h.commands.execute("workbench.action.moveActiveEditorGroupRight");
        expect(service().editorGroups.viewColumnOf(moved)).toBe(2);

        h.commands.execute("workbench.action.moveActiveEditorGroupRight");
        expect(service().editorGroups.viewColumnOf(moved)).toBe(2);
    });

    it("US-20: joinTwoGroups merges the next group in; a single group — no-op", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.joinTwoGroups");
        expect(service().editorGroups.groups.length).toBe(1);

        h.commands.execute("workbench.action.splitEditor");
        h.workbench.openFile(ws.path("beta.txt"));
        h.commands.execute("workbench.action.focusFirstEditorGroup");

        h.commands.execute("workbench.action.joinTwoGroups");

        const groups = service().editorGroups.groups;
        expect(groups.length).toBe(1);
        expect(groups[0].editorCount).toBe(2);
    });

    it("US-20: joinTwoGroups with an empty neighbor just collapses it", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.newGroupRight");
        h.commands.execute("workbench.action.focusFirstEditorGroup");

        h.commands.execute("workbench.action.joinTwoGroups");

        expect(service().editorGroups.groups.length).toBe(1);
        expect(service().editorGroups.groups[0].editorCount).toBe(1);
    });

    it("US-21: joinAllGroups with an empty active group — nothing to remember, the strip merges", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.newGroupRight");

        h.commands.execute("workbench.action.joinAllGroups");

        expect(service().editorGroups.groups.length).toBe(1);
        expect(service().editorGroups.groups[0].editorCount).toBe(1);
    });

    it("editorLayoutSingle reduces the strip to one column; a repeated call is a no-op", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");

        h.commands.execute("workbench.action.editorLayoutSingle");
        expect(service().editorGroups.groups.length).toBe(1);

        h.commands.execute("workbench.action.editorLayoutSingle");
        expect(service().editorGroups.groups.length).toBe(1);
    });

    it("US-23: across the strip axis the whole part resizes — without a panel there is nothing to take the height from", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.testApp.render();
        const before = service().editorGroups.groups[1].activePane!.view.layoutSize.height;

        h.commands.execute("workbench.action.increaseViewHeight");
        h.testApp.render();

        expect(service().editorGroups.groups[1].activePane!.view.layoutSize.height).toBe(before);
    });

    it("US-19: a second axis toggle restores the column strip", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");

        h.commands.execute("workbench.action.toggleEditorGroupLayout");
        h.commands.execute("workbench.action.toggleEditorGroupLayout");
        h.testApp.render();

        const groups = service().editorGroups.groups;
        const left = groups[0].activePane!.view;
        const right = groups[1].activePane!.view;
        expect(left.globalPosition.x).toBeLessThan(right.globalPosition.x);
        expect(left.globalPosition.y).toBe(right.globalPosition.y);
    });

    it("US-24: maximization follows the active group change", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.testApp.render();

        h.commands.execute("workbench.action.toggleMaximizeEditorGroup");
        h.testApp.render();
        h.commands.execute("workbench.action.focusFirstEditorGroup");
        h.testApp.render();

        const groups = service().editorGroups.groups;
        const part = h.testApp.querySelector("EditorPartElement")!;
        expect(h.testApp.querySelector(`#editorGroup-${String(groups[0].id)}`)!.layoutSize.width).toBe(
            part.layoutSize.width,
        );
        // The group frames itself: the editor is the whole part minus the frame's two side lines.
        expect(groups[0].activePane!.view.layoutSize.width).toBe(part.layoutSize.width - 2);
        expect(groups[1].activePane!.view.getAncestorPath().some((el) => el.hidden)).toBe(true);
    });

    it("groupOverlayHost of a collapsed group is null", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        const collapsed = service().editorGroups.activeGroup;
        const part = h.container.get(EditorPartComponentDIToken);
        expect(part.groupOverlayHost(collapsed.id)).not.toBeNull();

        collapsed.closeTab(0);

        expect(part.groupOverlayHost(collapsed.id)).toBeNull();
    });

    it("US-16: Close Editor Group closes the tabs and collapses the group", async () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.workbench.openFile(ws.path("beta.txt"));

        h.commands.execute("workbench.action.closeEditorsAndGroup");
        await vi.waitFor(() => {
            expect(service().editorGroups.groups.length).toBe(1);
        });

        expect(service().editorGroups.groups[0].editorCount).toBe(1);
        expect(service().getActiveEditor()!.uri.path.endsWith("alpha.txt")).toBe(true);
    });

    it("US-48: Cancel in the dialog aborts closing the group, the edit survives", async () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        const editor = service().getActiveEditor()!;
        editor.viewState.type("dirty!");

        h.commands.execute("workbench.action.closeEditorsInGroup");
        const dialogs = h.container.get(DialogServiceDIToken);
        await vi.waitFor(() => {
            expect(dialogs.getOpenConfirmSaveDialog()).not.toBeNull();
        });
        // The dialog must name the file it asks about: otherwise Save and Don't Save
        // are blind answers.
        h.testApp.render();
        // With the question mark: otherwise the assert would pass on the tab name in the strip
        // rather than on the dialog caption.
        expect(h.testApp.backend.screenToString()).toContain("alpha.txt?");

        dialogs.getOpenConfirmSaveDialog()!.onCancel?.();
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(service().editorGroups.activeGroup.editorCount).toBe(1);
        expect(editor.isModified).toBe(true);
    });

    it("US-48: Ctrl+K W closes the group from the tail — clean tabs go before the dialog", async () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.workbench.openFile(ws.path("beta.txt"));
        h.workbench.openFile(ws.path("gamma.txt"));
        // The dirty tab is the LEFTMOST: walking from the tail reaches it last.
        const dirty = service().editorGroups.activeGroup.getPanes()[0] as {
            viewState: { type(text: string): unknown };
        };
        dirty.viewState.type("dirty!");

        h.commands.execute("workbench.action.closeEditorsInGroup");
        const dialogs = h.container.get(DialogServiceDIToken);
        await vi.waitFor(() => {
            expect(dialogs.getOpenConfirmSaveDialog()).not.toBeNull();
        });
        dialogs.getOpenConfirmSaveDialog()!.onCancel?.();
        await new Promise((resolve) => setTimeout(resolve, 0));

        // Walking from the tail, beta and gamma close before the question about alpha, and
        // Cancel stops the series there. Walking from the head, the dialog would come up
        // on the very first step and nothing would close.
        expect(service().editorGroups.activeGroup.editorCount).toBe(1);
        expect(service().editorGroups.activeGroup.getPanes()[0].label).toBe("alpha.txt");
    });

    it("US-48: Save in the dialog writes the file and closes the tab", async () => {
        h.workbench.openFile(ws.path("beta.txt"));
        service().getActiveEditor()!.viewState.type("saved!");

        h.commands.execute("workbench.action.closeEditorsInGroup");
        const dialogs = h.container.get(DialogServiceDIToken);
        await vi.waitFor(() => {
            expect(dialogs.getOpenConfirmSaveDialog()).not.toBeNull();
        });

        dialogs.getOpenConfirmSaveDialog()!.onSave?.();
        await vi.waitFor(() => {
            expect(service().editorGroups.activeGroup.editorCount).toBe(0);
        });

        expect(fs.readFileSync(ws.path("beta.txt"), "utf8")).toContain("saved!");
    });

    it("US-48: Save in the dialog forces the write over an external file edit", async () => {
        h.workbench.openFile(ws.path("beta.txt"));
        service().getActiveEditor()!.viewState.type("saved!");
        // The file was changed externally. A regular save would fail here with a
        // conflict, but the close dialog must force the write: otherwise the tab
        // closes on Save while the edit never reaches the file.
        fs.writeFileSync(ws.path("beta.txt"), "external", "utf8");

        h.commands.execute("workbench.action.closeEditorsInGroup");
        const dialogs = h.container.get(DialogServiceDIToken);
        await vi.waitFor(() => {
            expect(dialogs.getOpenConfirmSaveDialog()).not.toBeNull();
        });
        dialogs.getOpenConfirmSaveDialog()!.onSave?.();
        await vi.waitFor(() => {
            expect(service().editorGroups.activeGroup.editorCount).toBe(0);
        });

        expect(fs.readFileSync(ws.path("beta.txt"), "utf8")).toContain("saved!");
    });

    it("US-22: Close All Editors walks all groups; an empty active group does not get in the way", async () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        h.workbench.openFile(ws.path("beta.txt"));
        h.commands.execute("workbench.action.newGroupRight");

        h.commands.execute("workbench.action.closeAllEditors");
        await vi.waitFor(() => {
            expect(service().editorGroups.groups.length).toBe(1);
        });

        expect(service().editorGroups.groups[0].editorCount).toBe(0);
    });

    it("US-22: Cancel in the dialog aborts Close All Editors", async () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        service().getActiveEditor()!.viewState.type("dirty!");

        h.commands.execute("workbench.action.closeAllEditors");
        const dialogs = h.container.get(DialogServiceDIToken);
        await vi.waitFor(() => {
            expect(dialogs.getOpenConfirmSaveDialog()).not.toBeNull();
        });

        dialogs.getOpenConfirmSaveDialog()!.onCancel?.();
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(service().editorGroups.groups[0].editorCount).toBe(1);
        expect(service().getActiveEditor()!.isModified).toBe(true);
    });

    it("US-22: Cancel in Close All Editors does not go for a second round", async () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        service().getActiveEditor()!.viewState.type("dirty!");
        h.commands.execute("workbench.action.newGroupRight");
        h.workbench.openFile(ws.path("beta.txt"));

        h.commands.execute("workbench.action.closeAllEditors");
        const dialogs = h.container.get(DialogServiceDIToken);
        await vi.waitFor(() => {
            expect(dialogs.getOpenConfirmSaveDialog()).not.toBeNull();
        });
        dialogs.getOpenConfirmSaveDialog()!.onCancel?.();
        await new Promise((resolve) => setTimeout(resolve, 0));

        // Cancel stops the walk over groups entirely. If the series returned "all closed",
        // the loop would start a second round and ask about the same tab again, so check
        // not only the state but also that no new dialog appears.
        expect(dialogs.getOpenConfirmSaveDialog()).toBeNull();
        expect(service().editorGroups.groups.length).toBe(2);
        expect(service().editorGroups.groups[1].editorCount).toBe(1);
    });

    it("US-49: collectDirty dedups a document open in two groups", () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("workbench.action.splitEditor");
        service().getActiveEditor()!.viewState.type("dirty!");

        expect(service().collectDirty().length).toBe(1);
    });

    it("US-5: Open to the Side from the tree; without a selected file — no-op", async () => {
        h.workbench.openFile(ws.path("alpha.txt"));
        h.commands.execute("explorer.openToSide");
        expect(service().editorGroups.groups.length).toBe(1);

        await h.workbench.activate();
        h.testApp.render();
        const tree = h.testApp.querySelector("TreeViewElement")!;
        tree.focus();
        h.testApp.render();

        h.commands.execute("explorer.openToSide");

        expect(service().editorGroups.groups.length).toBe(2);
        expect(service().editorGroups.viewColumnOf(service().editorGroups.activeGroup)).toBe(2);
        expect(service().getActiveEditor()!.uri.path.endsWith("alpha.txt")).toBe(true);
    });
});
