import * as fs from "node:fs";
import * as path from "node:path";

import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { type IScriptedSaveDialog, scriptedSaveDialog } from "../../../TestUtils/scriptedSaveDialog.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../base/common/uri.ts";
import { ConfigurationRegistry } from "../../platform/configuration/common/configurationRegistry.ts";
import { InMemoryConfigurationService } from "../../platform/configuration/common/inMemoryConfigurationService.ts";
import { type IUserDataPaths, resolveUserDataPaths } from "../../platform/environment/node/userDataPaths.ts";
import { ServiceAccessorDIToken } from "../../platform/instantiation/common/diContainer.ts";
import { loadState, type StateService } from "../../platform/state/node/stateService.ts";
import {
    IUserDataProfilesServiceDIToken,
    profileWorkspaceKeyOf,
} from "../../platform/userDataProfile/common/userDataProfile.ts";
import { IWorkspaceContextServiceDIToken } from "../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { computeWorkspaceId, resolveWorkspaceStorageDir } from "../../platform/workspace/common/workspaceId.ts";
import { CONFIGURATION_CONTRIBUTIONS } from "../common/configuration/configurationContributions.ts";
import { WorkspaceFolderOpenerDIToken } from "../contrib/files/browser/fileActions.ts";
import { DialogServiceDIToken } from "../services/dialogs/browser/dialogService.ts";
import { FileDialogServiceDIToken } from "../services/dialogs/browser/fileDialogService.ts";
import { ExtensionHostStopperDIToken } from "../services/extensions/common/extensions.ts";
import { LifecycleServiceDIToken } from "../services/lifecycle/browser/lifecycleService.ts";
import { HostProcessDIToken } from "../services/lifecycle/common/hostProcess.ts";
import { NotificationServiceDIToken } from "../services/notification/browser/notificationService.ts";
import { WorkspaceEditingServiceDIToken } from "../services/workspaces/browser/workspaceEditingService.ts";

import { reloadWindow } from "./actions/appActions.ts";

const QUESTION = "Do you want to save your workspace";

/** An untitled workspace is not lost silently: the question on the way out, and what each answer leaves on disk. */
describe("Workbench — leaving an untitled workspace", () => {
    let ws: ITempWorkspace;
    let userData: ITempWorkspace;
    let paths: IUserDataPaths;
    let state: StateService;
    let h: IAppHarness;
    let saveDialog: IScriptedSaveDialog;
    const exit = vi.fn();
    const restart = vi.fn();
    const stopExtensionHosts = vi.fn(() => Promise.resolve());

    beforeEach(() => {
        ws = createTempWorkspace({ prefix: "diode-leave-", files: { "a/one.txt": "1", "b/two.txt": "2" } });
        userData = createTempWorkspace({ prefix: "diode-leave-home-" });
        paths = resolveUserDataPaths({ homedir: "/never", userDataDir: userData.dir });
        saveDialog = scriptedSaveDialog();
        for (const mock of [exit, restart, stopExtensionHosts]) mock.mockClear();
    });

    afterEach(() => {
        h.dispose();
        state.dispose();
        ws.dispose();
        userData.dispose();
    });

    async function open(options: { readonly confirm?: boolean; readonly folderOnly?: boolean } = {}): Promise<void> {
        state = loadState(paths);
        h = createAppTestHarness({
            size: new Size(100, 30),
            workspaceFolder: ws.path("a"),
            stateService: state,
            configurationService: new InMemoryConfigurationService(
                new ConfigurationRegistry(CONFIGURATION_CONTRIBUTIONS),
                options.confirm === undefined ? {} : { "window.confirmSaveUntitledWorkspace": options.confirm },
            ),
            environment: {
                userHome: ws.dir,
                workspaceStorageDir: paths.workspaceStorageDir,
                untitledWorkspacesHome: paths.untitledWorkspacesHome,
            },
            containerOverrides: (container) => {
                container.bind(FileDialogServiceDIToken, () => saveDialog as never);
                container.bind(ExtensionHostStopperDIToken, () => ({ stopExtensionHosts }));
                container.bind(HostProcessDIToken, () => ({ exit, restart }));
            },
        });
        // As in main.ts: the state reaches the disk last.
        h.container.get(LifecycleServiceDIToken).onShutdownSync(() => {
            state.flushSync();
        });
        if (options.folderOnly !== true) {
            await h.container.get(WorkspaceEditingServiceDIToken).addFolder(Uri.file(ws.path("b")));
        }
    }

    const workspace = () => h.container.get(IWorkspaceContextServiceDIToken).getWorkspace();
    const folders = (): string[] => workspace().folders.map((folder) => folder.uri.fsPath);
    const untitled = (): string[] =>
        fs.existsSync(paths.untitledWorkspacesHome) ? fs.readdirSync(paths.untitledWorkspacesHome) : [];
    const storeOf = (file: string): string =>
        resolveWorkspaceStorageDir(paths.workspaceStorageDir, computeWorkspaceId(file));
    const currentFile = (): string => workspace().configuration?.fsPath ?? "";
    const dialog = () => h.container.get(DialogServiceDIToken).getOpenConfirmSaveDialog();
    const quit = (): Promise<unknown> => Promise.resolve(h.commands.execute("workbench.action.quit"));
    const openFolder = (dir: string): Promise<void> =>
        h.container.get(WorkspaceFolderOpenerDIToken).setWorkspaceFolder(ws.path(dir));
    const screen = (): string => {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    };
    const asked = async (): Promise<NonNullable<ReturnType<typeof dialog>>> => {
        await vi.waitFor(() => {
            expect(dialog()).not.toBeNull();
        });
        expect(screen()).toContain(QUESTION);
        return dialog()!;
    };

    it("quit, Cancel: upstream's question on screen, the window and the workspace stay", async () => {
        await open();
        const file = currentFile();
        const leaving = quit();
        const question = await asked();
        expect(screen()).toContain("Save your workspace if you plan to open it again.");
        expect(screen()).toMatch(/Don't Save.*Cancel.*Save/u);
        question.onCancel?.();
        await leaving;
        expect(exit).not.toHaveBeenCalled();
        expect(saveDialog.shown).toEqual([]);
        expect(currentFile()).toBe(file);
        expect(fs.existsSync(file)).toBe(true);
        expect(dialog()).toBeNull();
    });

    it("quit, Don't Save: the workspace, its store and its profile are gone for good", async () => {
        await open();
        const file = currentFile();
        const profiles = h.container.get(IUserDataProfilesServiceDIToken);
        await profiles.setProfileForWorkspace(profileWorkspaceKeyOf(file), await profiles.createNamedProfile("Work"));
        h.workbench.openFile(ws.path("a/one.txt"));
        state.flushSync();
        expect(fs.existsSync(storeOf(file))).toBe(true);
        // What the extensions store on the way out goes too.
        stopExtensionHosts.mockImplementationOnce(() => {
            fs.mkdirSync(path.join(storeOf(file), "pub.ext"), { recursive: true });
            return Promise.resolve();
        });
        h.workbench.openFile(ws.path("b/two.txt"));
        const leaving = quit();
        (await asked()).onDontSave?.();
        await leaving;
        expect(exit).toHaveBeenCalledOnce();
        expect(untitled()).toEqual([]);
        expect(fs.existsSync(storeOf(file))).toBe(false);
        expect(profiles.getProfileForWorkspace(profileWorkspaceKeyOf(file))?.name).not.toBe("Work");
    });

    it("quit, Save: the picked file gets the folders and the tabs, the untitled workspace is gone", async () => {
        await open();
        const file = currentFile();
        h.workbench.openFile(ws.path("a/one.txt"));
        saveDialog.answers.push(ws.path("w.code-workspace"));
        const leaving = quit();
        (await asked()).onSave?.();
        await leaving;
        expect(exit).toHaveBeenCalledOnce();
        expect(JSON.parse(fs.readFileSync(ws.path("w.code-workspace"), "utf-8"))).toMatchObject({
            folders: [{ path: "a" }, { path: "b" }],
        });
        expect(untitled()).toEqual([]);
        expect(fs.existsSync(storeOf(file))).toBe(false);
        const stored = fs.readFileSync(path.join(storeOf(ws.path("w.code-workspace")), "state.json"), "utf-8");
        expect(stored).toContain("one.txt");
    });

    it("quit, Save, no path picked: the window stays", async () => {
        await open();
        const leaving = quit();
        (await asked()).onSave?.();
        await leaving;
        expect(saveDialog.shown).toHaveLength(1);
        expect(exit).not.toHaveBeenCalled();
        expect(untitled()).toHaveLength(1);
    });

    it("quit, Save, the file cannot be written: an error, the window stays", async () => {
        await open();
        saveDialog.answers.push(ws.path("a/one.txt/w.code-workspace"));
        const leaving = quit();
        (await asked()).onSave?.();
        await leaving;
        expect(exit).not.toHaveBeenCalled();
        expect(workspace().isUntitled).toBe(true);
        expect(h.container.get(NotificationServiceDIToken).isEmpty()).toBe(false);
    });

    it("quit with an unsaved file: the file is asked about first, a Cancel there never gets to the workspace", async () => {
        await open();
        h.workbench.openFile(ws.path("a/one.txt"));
        h.workbench.focusEditor();
        h.testApp.sendKey("Z");
        const cancelled = quit();
        expect(screen()).toContain("one.txt?");
        dialog()!.onCancel?.();
        await cancelled;
        expect(dialog()).toBeNull();

        const leaving = quit();
        dialog()!.onDontSave?.();
        (await asked()).onCancel?.();
        await leaving;
        expect(exit).not.toHaveBeenCalled();
    });

    it("another veto keeps the window: the workspace is not asked about, nor deleted", async () => {
        await open({ confirm: false });
        h.container.get(LifecycleServiceDIToken).registerShutdownVeto(() => true);
        await quit();
        expect(exit).not.toHaveBeenCalled();
        expect(untitled()).toHaveLength(1);
    });

    it("window.confirmSaveUntitledWorkspace off: deleted without a question", async () => {
        await open({ confirm: false });
        await quit();
        expect(dialog()).toBeNull();
        expect(exit).toHaveBeenCalledOnce();
        expect(untitled()).toEqual([]);
    });

    it("Reload Window, also into another profile: no question, the workspace stays", async () => {
        await open();
        await h.commands.execute("workbench.action.reloadWindow");
        expect(restart).toHaveBeenCalledOnce();
        expect(untitled()).toHaveLength(1);
        expect(dialog()).toBeNull();
    });

    it("the inspector's shutdown asks nothing", async () => {
        await open();
        const proceed = vi.fn();
        await h.container.get(LifecycleServiceDIToken).requestShutdown(proceed, "inspector");
        expect(proceed).toHaveBeenCalledOnce();
        expect(untitled()).toHaveLength(1);
    });

    it("a reload into another workspace asks", async () => {
        await open();
        const leaving = reloadWindow(h.container.get(ServiceAccessorDIToken), { workspace: ws.path("a") });
        (await asked()).onDontSave?.();
        await leaving;
        expect(restart).toHaveBeenCalledWith({ workspace: ws.path("a") });
        expect(untitled()).toEqual([]);
    });

    it("Open Folder, Cancel: the untitled workspace stays open", async () => {
        await open();
        const leaving = openFolder("b");
        (await asked()).onCancel?.();
        await leaving;
        expect(folders()).toEqual([ws.path("a"), ws.path("b")]);
        expect(untitled()).toHaveLength(1);
    });

    it("Open Folder, Don't Save: the folder opens, its state is written, the untitled workspace is gone", async () => {
        await open();
        const file = currentFile();
        const leaving = openFolder("b");
        (await asked()).onDontSave?.();
        await leaving;
        expect(workspace().configuration).toBeUndefined();
        expect(folders()).toEqual([ws.path("b")]);
        h.workbench.openFile(ws.path("b/two.txt"));
        state.flushSync();
        expect(untitled()).toEqual([]);
        expect(fs.existsSync(storeOf(file))).toBe(false);
        expect(fs.readFileSync(path.join(storeOf(ws.path("b")), "state.json"), "utf-8")).toContain("two.txt");
    });

    it("Open Folder, Save: the workspace is saved, then the folder opens", async () => {
        await open();
        saveDialog.answers.push(ws.path("w.code-workspace"));
        const leaving = openFolder("b");
        (await asked()).onSave?.();
        await leaving;
        expect(fs.existsSync(ws.path("w.code-workspace"))).toBe(true);
        expect(folders()).toEqual([ws.path("b")]);
        expect(untitled()).toEqual([]);
    });

    it("Save Workspace As asks nothing, and a saved workspace is left without a question", async () => {
        await open();
        await h.container.get(WorkspaceEditingServiceDIToken).saveWorkspaceAs(Uri.file(ws.path("w.code-workspace")));
        await quit();
        expect(dialog()).toBeNull();
        expect(exit).toHaveBeenCalledOnce();
        expect(fs.existsSync(ws.path("w.code-workspace"))).toBe(true);
    });

    it("a folder window is left without a question", async () => {
        await open({ folderOnly: true });
        await openFolder("b");
        expect(folders()).toEqual([ws.path("b")]);
        await quit();
        expect(exit).toHaveBeenCalledOnce();
    });

    it("a folder window goes at once, without a turn of the event loop", async () => {
        await open({ folderOnly: true });
        const proceed = vi.fn();
        void h.container.get(LifecycleServiceDIToken).requestShutdown(proceed, "quit");
        expect(proceed).toHaveBeenCalledOnce();
    });

    it("an edit replaces the workspace file at once: another window never reads half of it", async () => {
        await open();
        const file = currentFile();
        const before = fs.statSync(file).ino;
        await h.container.get(WorkspaceEditingServiceDIToken).removeFolders([ws.path("b")]);
        expect(JSON.parse(fs.readFileSync(file, "utf-8"))).toMatchObject({
            folders: [{ path: ws.path("a") }],
        });
        expect(fs.statSync(file).ino).not.toBe(before);
    });

    it("startup deletes only the untitled workspaces that cannot be made out", async () => {
        const write = (id: string, content?: string): string => {
            const dir = path.join(paths.untitledWorkspacesHome, id);
            fs.mkdirSync(dir, { recursive: true });
            if (content !== undefined) fs.writeFileSync(path.join(dir, "workspace.json"), content);
            return path.join(dir, "workspace.json");
        };
        const broken = write("1", "not json");
        write("2", '{ "settings": {} }');
        write("3", JSON.stringify({ folders: [{ path: "/gone" }] }));
        write("4", '{ "folders": [{ "path": "/x" ');
        // Listed first: it does not stop the cleanup of the others.
        write("0");
        fs.mkdirSync(storeOf(broken), { recursive: true });
        await open({ folderOnly: true });
        await vi.waitFor(() => {
            expect(untitled()).toEqual(["0", "3", "4"]);
            expect(fs.existsSync(storeOf(broken))).toBe(false);
        });
    });
});
