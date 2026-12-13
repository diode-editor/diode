import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../TestUtils/TempWorkspace.ts";
import { EditorGroupsServiceDIToken } from "../../services/editor/common/editorGroupsService.ts";

/** vim `:tabn N`, `:b N`, `:tablast` (#1387). */
describe("openEditorAtIndex and lastEditorInGroup", () => {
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

    function activeTabName(): string {
        return groups().activeGroup.activePane!.uri.path.split("/").pop()!;
    }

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
