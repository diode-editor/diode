import * as fs from "node:fs";

import { Offset } from "@tuidom/core/common/geometryPromitives";
import { TUIContextMenuEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import type { TreeViewElement } from "@tuidom/elements/tree/treeViewElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { ContextKeyServiceDIToken } from "../../platform/contextkey/common/contextKeyService.ts";
import { ExplorerServiceDIToken } from "../contrib/files/browser/explorerService.ts";

import { WorkbenchComponentDIToken } from "./workbenchComponent.ts";
import { WorkbenchContextKeysDIToken } from "./workbenchContextKeys.ts";

/**
 * A window from a `.code-workspace` (upstream: any state but FOLDER) shows the folder as a row of its own,
 * labelled with the folder's `name`; Explorer never renames or deletes that row.
 */
describe("Explorer in a .code-workspace window — the workspace folder row", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let folder: string;

    beforeEach(async () => {
        ws = createTempWorkspace({
            prefix: "diode-workspace-roots-",
            files: { "proj/a.txt": "A", "proj/sub/b.txt": "B", "proj.code-workspace": "{}" },
        });
        // A dedicated trash: a wrong deletion stays reversible and ~/.local is left alone.
        vi.stubEnv("XDG_DATA_HOME", ws.path(".xdg"));
        folder = ws.path("proj");
        h = createAppTestHarness({});
        h.container
            .get(WorkbenchComponentDIToken)
            .openWorkspaceFile(ws.path("proj.code-workspace"), { folders: [{ path: folder, name: "Project" }] });
        await h.workbench.activate();
        await vi.waitFor(() => {
            expect(rows()).toContain("a.txt");
        });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
        vi.unstubAllEnvs();
    });

    function tree(): TreeViewElement<unknown> {
        const element = h.testApp.querySelector("#explorerView TreeViewElement");
        if (element === null) throw new Error("no explorer tree");
        return element as TreeViewElement<unknown>;
    }

    function rows(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    function focusTree(): void {
        tree().focus();
        h.testApp.render();
        h.container.get(WorkbenchContextKeysDIToken).update();
    }

    function rightClickRow(row: number): string {
        const element = tree();
        element.localPosition = new Offset(0, 0);
        element.dispatchEvent(
            new TUIContextMenuEvent({
                trigger: "mouse",
                button: "right",
                screenX: 2,
                screenY: row,
                localX: 2,
                localY: row,
            }),
        );
        return rows();
    }

    it("the folder is an expanded top-level row with its name; its entries are indented under it", () => {
        const lines = rows().split("\n");
        const root = lines.findIndex((line) => line.includes("Project"));
        expect(root).toBeGreaterThanOrEqual(0);
        expect(lines[root + 1]).toMatch(/\bsub\b/u);
        expect(lines[root + 2]).toMatch(/\ba\.txt\b/u);
        // One indent level deeper than the folder row.
        expect(lines[root + 1].indexOf("sub")).toBeGreaterThan(lines[root].indexOf("Project"));
    });

    it("Delete on the folder row asks nothing and leaves the disk alone", async () => {
        focusTree();
        expect(h.container.get(ContextKeyServiceDIToken).get("explorerResourceIsRoot")).toBe(true);

        h.testApp.sendKey("Delete");
        h.testApp.render();
        await h.commands.execute("fileOperations.deleteFile", [folder]);
        h.testApp.render();

        expect(h.testApp.querySelector("#confirmDialog")).toBeNull();
        expect(fs.existsSync(ws.path("proj/a.txt"))).toBe(true);
        expect(fs.existsSync(folder)).toBe(true);
    });

    it("F2 on the folder row opens no rename prompt", () => {
        focusTree();
        h.testApp.sendKey("F2");
        expect(rows()).not.toContain("Enter new name");
    });

    it("the folder row's menu has no Rename and Delete; a file row's has", () => {
        focusTree();
        const onRoot = rightClickRow(0);
        expect(onRoot).toContain("New File");
        // Upstream hides Copy and Cut on a root too.
        expect(onRoot).not.toMatch(/Copy\s+Ctrl\+C/u);
        expect(onRoot).not.toContain("Cut");
        expect(onRoot).not.toContain("Rename");
        expect(onRoot).not.toContain("Delete");
        h.testApp.sendKey("Escape");

        // Tree rows: Project, sub, a.txt.
        const onFile = rightClickRow(2);
        expect(onFile).toContain("Cut");
        expect(onFile).toMatch(/Copy\s+Ctrl\+C/u);
        expect(onFile).toContain("Rename");
        expect(onFile).toContain("Delete");
    });

    it("a selection of the folder and a file deletes only the file", async () => {
        focusTree();
        h.testApp.sendKey("Shift+ArrowDown");
        h.testApp.sendKey("Shift+ArrowDown");
        h.testApp.sendKey("Delete");
        h.testApp.render();
        expect(rows()).toContain("a.txt");
        h.testApp.sendKey("Enter");

        await vi.waitFor(() => {
            expect(fs.existsSync(ws.path("proj/a.txt"))).toBe(false);
        });
        expect(fs.existsSync(folder)).toBe(true);
    });

    it("a file selected under both nested roots is listed once in the delete confirmation", async () => {
        const explorer = h.container.get(ExplorerServiceDIToken);
        explorer.setWorkspaceRoots([
            { name: "Outer", path: folder },
            { name: "Inner", path: ws.path("proj/sub") },
        ]);
        await explorer.refresh();
        focusTree();
        // Expand "sub" under Outer. Rows: Outer, sub, b.txt, a.txt, Inner, b.txt.
        h.testApp.sendKey("ArrowDown");
        h.testApp.sendKey("ArrowRight");
        await vi.waitFor(() => {
            expect(rows().match(/b\.txt/gu)).toHaveLength(2);
        });
        h.testApp.sendKey("ArrowDown");
        for (let i = 0; i < 3; i++) h.testApp.sendKey("Shift+ArrowDown");
        // Both b.txt rows and the Inner root are selected: one path per file, the root dropped later by Delete.
        expect(explorer.getSelectedPaths()).toEqual([
            ws.path("proj/sub/b.txt"),
            ws.path("proj/a.txt"),
            ws.path("proj/sub"),
        ]);

        h.testApp.sendKey("Delete");

        await vi.waitFor(() => {
            expect(rows()).toContain("Are you sure you want to delete");
        });
        // Two files on disk are selected: a.txt and b.txt.
        expect(rows()).toContain("the following 2 files?");
    });

    it("the cursor off the folder row clears explorerResourceIsRoot", () => {
        focusTree();
        h.testApp.sendKey("ArrowDown");
        h.container.get(WorkbenchContextKeysDIToken).update();
        expect(h.container.get(ContextKeyServiceDIToken).get("explorerResourceIsRoot")).toBe(false);
    });
});
