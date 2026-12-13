import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../TestUtils/TempWorkspace.ts";
import { EditorGroupsServiceDIToken } from "../../services/editor/common/editorGroupsService.ts";

/** vim `Ctrl+W > < + -` (#1387). */
describe("increase/decreaseViewWidth/Height", () => {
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
