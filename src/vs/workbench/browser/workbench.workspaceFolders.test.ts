import * as fs from "node:fs";

import { ButtonElement } from "@tuidom/elements/button/buttonElement";
import { PopupMenuElement } from "@tuidom/elements/menu/popupMenuElement";
import type { TreeViewElement } from "@tuidom/elements/tree/treeViewElement";
import { parse as parseJsonc } from "jsonc-parser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { FakeFileWatcher } from "../../../TestUtils/configurationLayersFixture.ts";
import { rightClickTreeRow } from "../../../TestUtils/domQueries.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { settle } from "../../../TestUtils/timing.ts";
import { Uri } from "../../base/common/uri.ts";
import { CommandRegistryDIToken } from "../../platform/commands/common/commandRegistry.ts";
import { ConfigurationRegistryDIToken } from "../../platform/configuration/common/configurationRegistryDIToken.ts";
import { IConfigurationServiceDIToken } from "../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { IEnvironmentServiceDIToken } from "../../platform/environment/common/environment.ts";
import { IFileServiceDIToken } from "../../platform/files/common/files.ts";
import { IFileWatcherDIToken } from "../../platform/files/common/iFileWatcherDIToken.ts";
import { StateServiceDIToken } from "../../platform/state/common/iStateService.ts";
import { IUserDataProfilesServiceDIToken } from "../../platform/userDataProfile/common/userDataProfile.ts";
import { IWorkspaceContextServiceDIToken } from "../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { loadWorkspaceFile } from "../../platform/workspace/common/workspaceFile.ts";
import { DialogServiceDIToken } from "../services/dialogs/browser/dialogService.ts";
import { FileDialogServiceDIToken } from "../services/dialogs/browser/fileDialogService.ts";
import { NO_EXTENSION_HOSTS } from "../services/extensions/common/extensions.ts";
import { LifecycleServiceDIToken } from "../services/lifecycle/browser/lifecycleService.ts";
import { NotificationServiceDIToken } from "../services/notification/browser/notificationService.ts";
import { IUserDataProfileServiceDIToken } from "../services/userDataProfile/common/userDataProfile.ts";
import {
    WorkspaceEditingService,
    WorkspaceEditingServiceDIToken,
} from "../services/workspaces/browser/workspaceEditingService.ts";

const CONTENT = `{
    // the team's folders
    "folders": [{ "path": "a" }, { "path": "b", "name": "Backend" }],
    "settings": { "editor.tabSize": 2 } // keep
}
`;

const INVALID =
    "Unable to write into workspace configuration file. Please open the file to correct errors/warnings in it and try again.";

/** From the command or the file on disk to the frame: Add/Remove Folder in a window of a `.code-workspace`. */
describe("Workbench — folders of an open .code-workspace", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let file: string;
    let picked: Uri[] | undefined;
    const showOpenDialog = vi.fn(() => Promise.resolve(picked));
    let watcher: FakeFileWatcher;

    beforeEach(async () => {
        ws = createTempWorkspace({
            prefix: "diode-ws-folders-",
            files: {
                "w.code-workspace": CONTENT,
                "other.code-workspace": '{ "folders": [{ "path": "c" }] }',
                "a/src/one.txt": "1",
                "b/two.txt": "2",
                "c/three.txt": "3",
            },
        });
        file = ws.path("w.code-workspace");
        picked = undefined;
        showOpenDialog.mockClear();
        watcher = new FakeFileWatcher();
        h = createAppTestHarness({
            containerOverrides: (container) => {
                container.bind(FileDialogServiceDIToken, () => ({ showOpenDialog }) as never);
                container.bind(IFileWatcherDIToken, () => watcher);
            },
        });
        await openWorkspaceFile(file);
        await h.workbench.activate();
        await vi.waitFor(() => {
            expect(screen()).toContain("two.txt");
        });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    async function openWorkspaceFile(path: string): Promise<void> {
        h.workbench.openWorkspaceFile(
            path,
            await loadWorkspaceFile(path, (target) => fs.promises.readFile(target, "utf-8")),
        );
    }

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    function folders(): [string, string][] {
        return h.container
            .get(IWorkspaceContextServiceDIToken)
            .getWorkspace()
            .folders.map((folder) => [folder.name, folder.uri.fsPath]);
    }

    function storedFolders(): unknown {
        return (parseJsonc(fs.readFileSync(file, "utf-8")) as { folders: unknown }).folders;
    }

    async function editOnDisk(content: string): Promise<void> {
        fs.writeFileSync(file, content);
        watcher.fire(file);
        // An edit that changes nothing goes last in the service's queue.
        await h.container.get(WorkspaceEditingServiceDIToken).removeFolders([]);
    }

    function tree(): TreeViewElement<unknown> {
        return h.testApp.querySelector("#explorerView TreeViewElement") as TreeViewElement<unknown>;
    }

    /** Row `row` of the Explorer tree, from 0. */
    function openContextMenu(row: number): string {
        rightClickTreeRow(tree(), row);
        return screen();
    }

    it("Add Folder from the palette: the dialog, the file rewritten with its comments, a new expanded root", async () => {
        picked = [Uri.file(ws.path("c"))];
        await h.commands.execute("workbench.action.addRootFolder");

        expect(showOpenDialog).toHaveBeenCalledWith({
            title: "Add Folder to Workspace",
            openLabel: "Add",
            canSelectFiles: false,
            canSelectFolders: true,
        });
        expect(storedFolders()).toEqual([{ path: "a" }, { path: "b", name: "Backend" }, { path: "c" }]);
        const text = fs.readFileSync(file, "utf-8");
        expect(text).toContain("// the team's folders");
        expect(text).toContain('"settings": { "editor.tabSize": 2 } // keep');
        await vi.waitFor(() => {
            expect(screen()).toMatch(/Backend[^]*two\.txt[^]*│\W*c\s*│[^]*three\.txt/u);
        });
    });

    it("repeated commands do not push the list further right each time", async () => {
        // The file starts on one line, so the only indentation the next command finds is the one it wrote itself.
        await editOnDisk('{ "folders": [{ "path": "a" }] }');
        picked = [Uri.file(ws.path("c"))];
        await h.commands.execute("addRootFolder");
        const once = fs.readFileSync(file, "utf-8");
        for (let i = 0; i < 3; i++) {
            await h.commands.execute("removeRootFolder", [ws.path("c")]);
            await h.commands.execute("addRootFolder");
        }

        expect(fs.readFileSync(file, "utf-8")).toBe(once);
    });

    it("a cancelled dialog and a folder already in the workspace write nothing", async () => {
        fs.utimesSync(file, 1000, 1000);
        await h.commands.execute("addRootFolder");
        picked = [Uri.file(ws.path("b"))];
        await h.commands.execute("addRootFolder");

        expect(fs.readFileSync(file, "utf-8")).toBe(CONTENT);
        expect(fs.statSync(file).mtimeMs).toBe(1_000_000);
        expect(folders()).toHaveLength(2);
        expect(h.container.get(NotificationServiceDIToken).isEmpty()).toBe(true);
    });

    it("the tree keeps what is expanded and selected when a folder before it goes", async () => {
        picked = [Uri.file(ws.path("c"))];
        // Rows: a, src, Backend, two.txt. `src` is expanded by hand.
        tree().focus();
        h.testApp.sendKey("ArrowDown");
        h.testApp.sendKey("ArrowRight");
        await vi.waitFor(() => {
            expect(screen()).toContain("one.txt");
        });
        const before = tree();

        await h.commands.execute("addRootFolder");
        await h.commands.execute("removeRootFolder", [ws.path("b")]);

        await vi.waitFor(() => {
            expect(screen()).toContain("three.txt");
            expect(screen()).not.toContain("two.txt");
        });
        expect(tree()).toBe(before);
        expect(screen()).toContain("one.txt");
        expect(tree().getSelectedNode()).toMatchObject({ path: ws.path("a/src") });
    });

    it("a folder removed and added again is a fresh root: its subfolders are collapsed", async () => {
        tree().focus();
        h.testApp.sendKey("ArrowDown");
        h.testApp.sendKey("ArrowRight");
        await vi.waitFor(() => {
            expect(screen()).toContain("one.txt");
        });

        await h.commands.execute("removeRootFolder", [ws.path("a")]);
        await vi.waitFor(() => {
            expect(screen()).not.toContain("src");
        });
        picked = [Uri.file(ws.path("a"))];
        await h.commands.execute("addRootFolder");

        await vi.waitFor(() => {
            expect(screen()).toContain("src");
        });
        expect(screen()).not.toContain("one.txt");
    });

    it("Remove Folder in a root's menu takes every selected root; files on disk and open tabs stay", async () => {
        h.workbench.openFile(ws.path("b/two.txt"));
        picked = [Uri.file(ws.path("c"))];
        await h.commands.execute("addRootFolder");
        await vi.waitFor(() => {
            expect(screen()).toContain("three.txt");
        });
        tree().focus();
        // Rows: a, src, Backend, two.txt, c, three.txt: everything is selected, files included.
        h.testApp.sendKey("Home");
        for (let i = 0; i < 5; i++) h.testApp.sendKey("Shift+ArrowDown");
        expect(tree().getSelectedNodes()).toHaveLength(6);

        const menu = openContextMenu(2);
        expect(menu).toContain("Add Folder to Workspace...");
        expect(menu).toMatch(/Remove Folder from Workspace\s/u);
        activateMenuItem("Remove Folder from Workspace");

        await vi.waitFor(() => {
            expect(folders()).toEqual([]);
        });
        expect(storedFolders()).toEqual([]);
        expect(h.container.get(IWorkspaceContextServiceDIToken).getWorkbenchState()).toBe("workspace");
        expect(screen()).toContain("You have not yet added a");
        expect(fs.existsSync(ws.path("b/two.txt"))).toBe(true);
        expect(h.activeEditor().absoluteFilePath).toBe(ws.path("b/two.txt"));
    });

    function activateMenuItem(label: string): void {
        const menu = h.testApp.querySelector("PopupMenuElement");
        if (!(menu instanceof PopupMenuElement)) throw new Error("no menu");
        const target = menu.entries.findIndex((entry) => entry.type !== "separator" && entry.label === label);
        for (let i = 0; i < menu.entries.length && menu.selectedIndex !== target; i++) h.testApp.sendKey("ArrowDown");
        expect(menu.selectedIndex).toBe(target);
        h.testApp.sendKey("Enter");
    }

    it("the menu of a file has neither command", () => {
        // Rows: a, src, Backend, two.txt.
        const menu = openContextMenu(3);
        expect(menu).toContain("Rename");
        expect(menu).not.toContain("Folder to Workspace");
        expect(menu).not.toContain("Folder from Workspace");
    });

    it("Remove Folder from the palette asks which one: its name with the parent directory", async () => {
        const done = h.commands.execute("workbench.action.removeRootFolder");
        const shown = screen();
        expect(shown).toContain("Select workspace folder");
        expect(shown).toMatch(/Backend\s+\/\S*diode-ws-folders-/u);
        h.testApp.sendKey("ArrowDown");
        h.testApp.sendKey("Enter");
        await done;

        expect(storedFolders()).toEqual([{ path: "a" }]);
        expect(folders()).toEqual([["a", ws.path("a")]]);
    });

    it("Escape in the folder picker removes nothing", async () => {
        const done = h.commands.execute("workbench.action.removeRootFolder");
        h.testApp.render();
        h.testApp.sendKey("Escape");
        await done;
        expect(fs.readFileSync(file, "utf-8")).toBe(CONTENT);
    });

    it("the first folder in a workspace without folders comes from the welcome button", async () => {
        await editOnDisk('{ "folders": [] }');
        expect(screen()).toContain("[ Add Folder ]");
        picked = [Uri.file(ws.path("c"))];
        const welcome = h.testApp.querySelector("#viewPlaceholder-workbench-explorer-fileView");
        const button = welcome?.getChildren().find((child) => child instanceof ButtonElement);
        button?.onActivate?.();

        await vi.waitFor(() => {
            expect(screen()).toContain("three.txt");
        });
        expect(storedFolders()).toEqual([{ path: "c" }]);
    });

    it("an edit of the file by hand applies live: folders, names and order", async () => {
        await editOnDisk('{ "folders": [{ "path": "c" }, { "path": "b", "name": "Server" }] }');

        expect(folders()).toEqual([
            ["c", ws.path("c")],
            ["Server", ws.path("b")],
        ]);
        await vi.waitFor(() => {
            expect(screen()).toMatch(/│\W*c\s*│[^]*three\.txt[^]*Server[^]*two\.txt/u);
        });
        expect(screen()).not.toContain("Backend");
    });

    it("each save is picked up from the file watcher alone; a broken one is silently skipped", async () => {
        const unhandled = vi.fn();
        process.on("unhandledRejection", unhandled);
        try {
            const save = (content: string): void => {
                fs.writeFileSync(file, content);
                watcher.fire(file);
            };
            save('{ "folders": [{ "path": "c" }] }');
            await vi.waitFor(() => {
                expect(folders()).toEqual([["c", ws.path("c")]]);
            });
            save('{ "folders": [{ "path": "a" ');
            await settle();
            expect(folders()).toEqual([["c", ws.path("c")]]);
            save('{ "folders": [{ "path": "a" }] }');
            await vi.waitFor(() => {
                expect(folders()).toEqual([["a", ws.path("a")]]);
            });
            expect(unhandled).not.toHaveBeenCalled();
        } finally {
            process.off("unhandledRejection", unhandled);
        }
    });

    it("a workspace opened before the service exists, as at startup, is followed too", () => {
        const own = new FakeFileWatcher();
        const get = h.container.get.bind(h.container);
        const service = new WorkspaceEditingService(
            get(IWorkspaceContextServiceDIToken),
            get(IFileServiceDIToken),
            own,
            get(IConfigurationServiceDIToken),
            get(NotificationServiceDIToken),
            get(CommandRegistryDIToken),
            { updateWorkspaceFolders: vi.fn(), enterWorkspace: vi.fn() },
            get(FileDialogServiceDIToken),
            get(IEnvironmentServiceDIToken),
            get(ConfigurationRegistryDIToken),
            get(IUserDataProfilesServiceDIToken),
            get(IUserDataProfileServiceDIToken),
            NO_EXTENSION_HOSTS,
            get(LifecycleServiceDIToken),
            get(DialogServiceDIToken),
            get(StateServiceDIToken),
        );
        expect(own.watched()).toEqual([file]);
        service.dispose();
    });

    it("removing every folder at once succeeds", async () => {
        await h.container.get(WorkspaceEditingServiceDIToken).removeFolders([ws.path("a"), ws.path("b")]);
        expect(folders()).toEqual([]);
        expect(h.container.get(NotificationServiceDIToken).isEmpty()).toBe(true);
    });

    it("while the file is broken the folders stay; once it is fixed they follow", async () => {
        await editOnDisk('{ "folders": [{ "path": "c" ');
        expect(folders()).toHaveLength(2);
        await editOnDisk('{ "folders": [{ "path": "c" }] }');
        expect(folders()).toEqual([["c", ws.path("c")]]);
    });

    it("a change of anything but the folders is not a folder change", async () => {
        const changed = vi.fn();
        h.container.get(IWorkspaceContextServiceDIToken).onDidChangeWorkspaceFolders(changed);
        await editOnDisk(CONTENT.replace("2 }", "8 }"));
        expect(changed).not.toHaveBeenCalled();
        await editOnDisk(CONTENT.replace("Backend", "Server"));
        expect(changed).toHaveBeenCalledTimes(1);
    });

    it("another opened workspace: its file is followed, the old one no longer is", async () => {
        const other = ws.path("other.code-workspace");
        await openWorkspaceFile(other);
        expect(watcher.watched().filter((path) => path.endsWith(".code-workspace"))).toEqual([other]);

        h.workbench.setWorkspaceFolder(ws.path("a"));
        expect(watcher.watched().filter((path) => path.endsWith(".code-workspace"))).toEqual([]);
    });

    it("the message about a broken file, closed without an answer, opens nothing", async () => {
        fs.writeFileSync(file, "{");
        await h.commands.execute("removeRootFolder", [ws.path("a")]);
        const execute = vi.spyOn(h.container.get(CommandRegistryDIToken), "execute");
        const notifications = h.container.get(NotificationServiceDIToken);
        notifications.dismiss(notifications.current()?.id ?? -1);
        await settle();
        expect(notifications.isEmpty()).toBe(true);
        expect(execute).not.toHaveBeenCalledWith("workbench.openFile", file);
    });

    it("a broken file is not touched: the message offers to open it", async () => {
        const broken = '{ "folders": [{ "path": "a" } ';
        fs.writeFileSync(file, broken);
        picked = [Uri.file(ws.path("c"))];
        await h.commands.execute("addRootFolder");

        expect(fs.readFileSync(file, "utf-8")).toBe(broken);
        expect(folders()).toHaveLength(2);
        const notifications = h.container.get(NotificationServiceDIToken);
        const shown = notifications.current();
        expect(shown).toMatchObject({
            severity: "error",
            message: INVALID,
            modal: false,
            items: ["Open Workspace Configuration"],
        });
        notifications.answer(shown?.id ?? -1, 0);
        await vi.waitFor(() => {
            expect(h.activeEditor().absoluteFilePath).toBe(file);
        });
    });

    it("a file that cannot be read shows its own reason, without the button", async () => {
        fs.rmSync(file);
        await h.commands.execute("removeRootFolder", [ws.path("a")]);
        const [shown] = h.container.get(NotificationServiceDIToken).passive();
        expect(shown).toMatchObject({ severity: "error", modal: false, items: [] });
        expect(shown.message).toContain("w.code-workspace");
        expect(folders()).toHaveLength(2);
    });

    it("Save Workspace As without extension hosts to stop: the window goes on in the copy", async () => {
        await h.container.get(WorkspaceEditingServiceDIToken).saveWorkspaceAs(Uri.file(ws.path("copy.code-workspace")));
        expect(h.container.get(IWorkspaceContextServiceDIToken).getWorkspace().configuration?.fsPath).toBe(
            ws.path("copy.code-workspace"),
        );
    });

    it("without folders there is nothing to remove: the picker does not open", async () => {
        await editOnDisk('{ "folders": [] }');
        void h.commands.execute("workbench.action.removeRootFolder");
        expect(screen()).not.toContain("Select workspace folder");
    });
});
