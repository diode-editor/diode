import * as fs from "node:fs";
import * as path from "node:path";

import { parse as parseJsonc } from "jsonc-parser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../base/common/uri.ts";
import { IWorkspaceContextServiceDIToken } from "../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { loadWorkspaceFile } from "../../platform/workspace/common/workspaceFile.ts";
import { NotificationServiceDIToken } from "../services/notification/browser/notificationService.ts";
import { WorkspaceEditingServiceDIToken } from "../services/workspaces/browser/workspaceEditingService.ts";

/** What `vscode.workspace.updateWorkspaceFolders` does to the window, its workspace file and the frame. */
describe("Workbench — folders changed by an extension (WorkspaceEditingService.updateFolders)", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-update-folders-",
            files: {
                "w.code-workspace": '{\n  // ours\n  "folders": [{ "path": "a" }, { "path": "b" }]\n}\n',
                "a/one.txt": "1",
                "b/two.txt": "2",
                "c/three.txt": "3",
            },
        });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function open(folder?: string): void {
        h = createAppTestHarness({
            workspaceFolder: folder === undefined ? undefined : ws.path(folder),
            environment: { userHome: ws.dir, untitledWorkspacesHome: ws.path("Workspaces") },
        });
    }

    async function openFile(): Promise<string> {
        open();
        const file = ws.path("w.code-workspace");
        h.workbench.openWorkspaceFile(file, await loadWorkspaceFile(file, (p) => fs.promises.readFile(p, "utf-8")));
        return file;
    }

    const folder = (name: string, label = path.basename(name)) => ({ uri: Uri.file(ws.path(name)), name: label });
    const update = (index: number, deleteCount: number, ...add: { uri: Uri; name: string }[]): Promise<void> =>
        h.container.get(WorkspaceEditingServiceDIToken).updateFolders(index, deleteCount, add);
    const workspace = () => h.container.get(IWorkspaceContextServiceDIToken).getWorkspace();
    const folders = (): string[] =>
        workspace().folders.map(({ name, uri }) => `${name}=${path.relative(ws.dir, uri.fsPath)}`);
    const stored = (): unknown =>
        (parseJsonc(fs.readFileSync(workspace().configuration?.fsPath ?? "", "utf-8")) as { folders: unknown }).folders;
    const screen = (): string => {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    };

    it("an open workspace: the file is edited in place, names included, and Explorer follows", async () => {
        const file = await openFile();
        await update(1, 0, folder("c", "Web"));
        expect(workspace().configuration?.fsPath).toBe(file);
        expect(folders()).toEqual(["a=a", "Web=c", "b=b"]);
        expect(stored()).toEqual([{ path: "a" }, { name: "Web", path: "c" }, { path: "b" }]);
        expect(fs.readFileSync(file, "utf-8")).toContain("// ours");
        await vi.waitFor(() => {
            expect(screen()).toMatch(/one\.txt[^]*Web[^]*three\.txt[^]*two\.txt/u);
        });
    });

    it("an open workspace: replace, rename, remove down to none", async () => {
        const file = await openFile();
        await update(0, 1, folder("c"));
        expect(folders()).toEqual(["c=c", "b=b"]);
        await update(1, 1, folder("b", "Back"));
        expect(folders()).toEqual(["c=c", "Back=b"]);
        await update(0, 2);
        expect(folders()).toEqual([]);
        expect(workspace().configuration?.fsPath).toBe(file);
    });

    it("an open workspace: a file is not added, a folder that does not exist is", async () => {
        const file = await openFile();
        const before = fs.readFileSync(file, "utf-8");
        await update(2, 0, folder("a/one.txt"));
        expect(fs.readFileSync(file, "utf-8")).toBe(before);
        await update(2, 0, folder("missing"), folder("a/one.txt"));
        expect(folders()).toEqual(["a=a", "b=b", "missing=missing"]);
    });

    it("a trailing separator is not another folder", async () => {
        await openFile();
        await update(2, 0, folder("b/", "again"), folder("c/", "c"));
        expect(folders()).toEqual(["a=a", "b=b", "c=c"]);
        expect(workspace().folders[2].uri.fsPath).toBe(ws.path("c"));
    });

    it("the folders to remove are the ones at the time of the call, whatever waits in the queue", async () => {
        await openFile();
        await Promise.all([
            h.container.get(WorkspaceEditingServiceDIToken).removeFolders([ws.path("a")]),
            update(1, 1, folder("c")),
        ]);
        expect(folders()).toEqual(["c=c"]);
    });

    it("an empty window: an untitled workspace of the folder", async () => {
        open();
        await update(0, 0, folder("a", "Front"));
        expect(workspace().isUntitled).toBe(true);
        expect(folders()).toEqual(["Front=a"]);
        expect(stored()).toEqual([{ name: "Front", path: ws.path("a") }]);
    });

    it("a folder window, add: an untitled workspace of both, in the order asked for", async () => {
        open("a");
        await update(0, 0, folder("b"), folder("c"));
        expect(workspace().isUntitled).toBe(true);
        expect(folders()).toEqual(["b=b", "c=c", "a=a"]);
        await vi.waitFor(() => {
            expect(screen()).toMatch(/two\.txt[^]*three\.txt[^]*one\.txt/u);
        });
    });

    it("a folder window, replace and remove the only folder: a workspace, not Open Folder and not an empty window", async () => {
        open("a");
        await update(0, 1, folder("b"));
        expect(workspace().isUntitled).toBe(true);
        expect(folders()).toEqual(["b=b"]);
        h.dispose();

        open("a");
        await update(0, 1);
        expect(workspace().isUntitled).toBe(true);
        expect(folders()).toEqual([]);
        h.dispose();

        open("a");
        await h.container.get(WorkspaceEditingServiceDIToken).removeFolders([ws.path("a")]);
        expect(stored()).toEqual([]);
        expect(h.container.get(IWorkspaceContextServiceDIToken).getWorkbenchState()).toBe("workspace");
    });

    // As upstream: only an open workspace looks at the disk.
    it("a folder window, a file: an untitled workspace that names it", async () => {
        open("a");
        await update(1, 0, folder("b/two.txt"));
        expect(folders()).toEqual(["a=a", "two.txt=b/two.txt"]);
    });

    it("a folder window, the same folder again: nothing", async () => {
        open("a");
        await update(1, 0, folder("a/", "again"));
        expect(workspace().configuration).toBeUndefined();
        expect(fs.existsSync(ws.path("Workspaces"))).toBe(false);
    });

    it("a broken file and a folder that is not local: rejected without a message of its own, the window stays", async () => {
        const file = await openFile();
        await expect(update(2, 0, { uri: Uri.parse("memfs:/x"), name: "x" })).rejects.toThrow(
            "Only local folders can be added, not memfs:/x",
        );
        fs.writeFileSync(file, "{");
        await expect(update(2, 0, folder("c"))).rejects.toThrow("Invalid workspace file");
        expect(folders()).toEqual(["a=a", "b=b"]);
        expect(h.container.get(NotificationServiceDIToken).isEmpty()).toBe(true);
    });
});
