import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../base/common/uri.ts";
import { DialogServiceDIToken } from "../services/dialogs/browser/dialogService.ts";
import { WorkspaceEditingServiceDIToken } from "../services/workspaces/browser/workspaceEditingService.ts";

/** A split terminal pane is often narrower than the question on one line. */
describe("Workbench — the untitled workspace question in a narrow terminal", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(() => {
        ws = createTempWorkspace({ prefix: "diode-leave-narrow-", files: { "a/one.txt": "1", "b/two.txt": "2" } });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    it("60 columns: the whole question is on screen, wrapped, with all three buttons", async () => {
        h = createAppTestHarness({
            size: new Size(60, 20),
            workspaceFolder: ws.path("a"),
            environment: { userHome: ws.dir, untitledWorkspacesHome: ws.path("Workspaces") },
        });
        await h.container.get(WorkspaceEditingServiceDIToken).addFolder(Uri.file(ws.path("b")));
        void h.commands.execute("workbench.action.quit");
        await vi.waitFor(() => {
            expect(h.container.get(DialogServiceDIToken).getOpenConfirmSaveDialog()).not.toBeNull();
        });
        h.testApp.render();

        // Only what is inside the dialog's frame, the line breaks aside.
        const lines = h.testApp.backend.screenToString().split("\n");
        const top = lines.findIndex((line) => line.includes("Visual Studio Code")) - 1;
        const [left, right] = [lines[top].lastIndexOf("╭"), lines[top].lastIndexOf("╮")];
        const text = lines
            .slice(top + 1)
            .map((line) => line.slice(left + 1, right).trim())
            .join(" ");
        expect(text).toMatch(/\[ Don't Save \].*\[ Cancel \].*\[ Save \]/u);
        expect(text).toContain("Do you want to save your workspace configuration as a file?");
    });
});
