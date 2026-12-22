import * as fs from "node:fs";
import * as path from "node:path";

import { parse as parseJsonc } from "jsonc-parser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { type IScriptedSaveDialog, scriptedSaveDialog } from "../../../TestUtils/scriptedSaveDialog.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../base/common/uri.ts";
import { ConfigurationRegistry } from "../../platform/configuration/common/configurationRegistry.ts";
import { ConfigurationRegistryDIToken } from "../../platform/configuration/common/configurationRegistryDIToken.ts";
import { InMemoryConfigurationService } from "../../platform/configuration/common/inMemoryConfigurationService.ts";
import { resolveUserDataPaths } from "../../platform/environment/node/userDataPaths.ts";
import { loadState, type StateService } from "../../platform/state/node/stateService.ts";
import {
    IUserDataProfilesServiceDIToken,
    profileWorkspaceKeyOf,
} from "../../platform/userDataProfile/common/userDataProfile.ts";
import { IWorkspaceContextServiceDIToken } from "../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { loadWorkspaceFile } from "../../platform/workspace/common/workspaceFile.ts";
import { computeWorkspaceId, resolveWorkspaceStorageDir } from "../../platform/workspace/common/workspaceId.ts";
import { CONFIGURATION_CONTRIBUTIONS } from "../common/configuration/configurationContributions.ts";
import { OPEN_EDITORS_STATE } from "../common/stateKeys.ts";
import { FileDialogServiceDIToken } from "../services/dialogs/browser/fileDialogService.ts";
import { EditorServiceDIToken } from "../services/editor/common/editorService.ts";
import { ExtensionHostStopperDIToken } from "../services/extensions/common/extensions.ts";
import { NotificationServiceDIToken } from "../services/notification/browser/notificationService.ts";
import { IUserDataProfileServiceDIToken } from "../services/userDataProfile/common/userDataProfile.ts";
import { WorkspaceEditingServiceDIToken } from "../services/workspaces/browser/workspaceEditingService.ts";

/** The transitions between an empty window, a folder, an untitled and a saved workspace, down to the disk and the frame. */
describe("Workbench — untitled workspace and Save Workspace As", () => {
    let ws: ITempWorkspace;
    let userData: ITempWorkspace;
    let state: StateService;
    let workspaceStorageDir: string;
    let untitledWorkspacesHome: string;
    let h: IAppHarness;
    let saveDialog: IScriptedSaveDialog;
    let settingsOfFolder: Record<string, unknown>;
    const stopExtensionHosts = vi.fn(() => Promise.resolve());

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-untitled-",
            files: {
                "a/one.txt": "1",
                "b/two.txt": "2",
                "saved/w.code-workspace":
                    '{\n  // ours\n  "folders": [{ "path": "../a", "name": "Front" }],\n  "x": 1\n}\n',
            },
        });
        userData = createTempWorkspace({ prefix: "diode-untitled-home-" });
        saveDialog = scriptedSaveDialog();
        settingsOfFolder = {};
        stopExtensionHosts.mockReset().mockResolvedValue(undefined);
    });

    afterEach(() => {
        h.dispose();
        state.dispose();
        ws.dispose();
        userData.dispose();
    });

    function open(workspaceFolder?: string): void {
        const paths = resolveUserDataPaths({ homedir: "/never", userDataDir: userData.dir });
        state = loadState(paths);
        ({ workspaceStorageDir, untitledWorkspacesHome } = paths);
        const registry = new ConfigurationRegistry([
            ...CONFIGURATION_CONTRIBUTIONS,
            {
                id: "test",
                properties: {
                    "t.window": { scope: "window", type: "string", default: "" },
                    "t.unset": { scope: "window", type: "string", default: "" },
                    "t.resource": { scope: "resource", type: "string", default: "" },
                },
            },
        ]);
        h = createAppTestHarness({
            workspaceFolder,
            stateService: state,
            configurationService: new InMemoryConfigurationService(registry, {}, settingsOfFolder),
            environment: {
                userHome: ws.dir,
                workspaceStorageDir,
                untitledWorkspacesHome,
            },
            containerOverrides: (container) => {
                container.bind(FileDialogServiceDIToken, () => saveDialog as never);
                container.bind(ExtensionHostStopperDIToken, () => ({ stopExtensionHosts }));
                container.bind(ConfigurationRegistryDIToken, () => registry);
            },
        });
        // Wide enough for the whole name of the workspace in the Explorer's header.
        h.workbench.workbenchLayout.setLeftPanelWidth(50);
    }

    async function openSaved(): Promise<string> {
        open();
        const file = ws.path("saved/w.code-workspace");
        h.workbench.openWorkspaceFile(file, await loadWorkspaceFile(file, (p) => fs.promises.readFile(p, "utf-8")));
        return file;
    }

    const editing = () => h.container.get(WorkspaceEditingServiceDIToken);
    const workspace = () => h.container.get(IWorkspaceContextServiceDIToken).getWorkspace();
    const currentFile = (): string => workspace().configuration?.fsPath ?? "";
    const folders = (): string[] => workspace().folders.map((folder) => folder.uri.fsPath);
    const add = (name: string): Promise<void> => editing().addFolder(Uri.file(ws.path(name)));
    const saveAs = (name: string): Promise<void> => editing().saveWorkspaceAs(Uri.file(ws.path(name)));
    const stored = (file: string): unknown => parseJsonc(fs.readFileSync(file, "utf-8"));
    const untitledHome = (): string => untitledWorkspacesHome;
    const untitled = (): string[] => (fs.existsSync(untitledHome()) ? fs.readdirSync(untitledHome()) : []);
    /** With and without buttons. */
    const notifications = (): string[] => {
        const service = h.container.get(NotificationServiceDIToken);
        return [service.current(), ...service.passive()].flatMap((item) => (item === null ? [] : [item.message]));
    };
    const screen = (): string => {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    };

    it("empty window, Add Folder: an untitled workspace of that folder", async () => {
        open();
        await add("a");
        expect(workspace().isUntitled).toBe(true);
        expect(path.dirname(path.dirname(currentFile()))).toBe(untitledHome());
        expect(path.basename(currentFile())).toBe("workspace.json");
        expect(stored(currentFile())).toEqual({ folders: [{ path: ws.path("a") }] });
        expect(folders()).toEqual([ws.path("a")]);
        await vi.waitFor(() => {
            expect(screen()).toContain("one.txt");
        });
        expect(screen().toLowerCase()).toContain("untitled (workspace)");
    });

    it("folder window, Add another: both folders, the tab and its unsaved edit stay", async () => {
        open(ws.path("a"));
        h.workbench.openFile(ws.path("a/one.txt"));
        h.testApp.backend.sendKey("Z");
        await add("b");
        expect(folders()).toEqual([ws.path("a"), ws.path("b")]);
        await vi.waitFor(() => {
            expect(screen()).toMatch(/one\.txt[^]*two\.txt/u);
        });
        const editors = h.container.get(EditorServiceDIToken);
        expect(editors.getOpenFilePaths()).toEqual([ws.path("a/one.txt")]);
        expect(screen()).toContain("Z1");
    });

    it("two adds at once from a folder window end up in one workspace", async () => {
        ws.writeFile("c/three.txt", "3");
        open(ws.path("a"));
        await Promise.all([add("b"), add("c")]);
        expect(folders()).toEqual([ws.path("a"), ws.path("b"), ws.path("c")]);
        expect(untitled()).toHaveLength(1);
    });

    it("Add right after Save As goes to the saved file", async () => {
        open(ws.path("a"));
        await add("a2");
        await Promise.all([saveAs("w.code-workspace"), add("b")]);
        expect(currentFile()).toBe(ws.path("w.code-workspace"));
        expect(folders()).toEqual([ws.path("a"), ws.path("a2"), ws.path("b")]);
        expect(notifications()).toEqual([]);
    });

    it("folder window, Add the same folder or Remove a foreign one: nothing", async () => {
        open(ws.path("a"));
        await add("a");
        await editing().removeFolders([ws.path("b")]);
        expect(workspace().configuration).toBeUndefined();
        expect(untitled()).toEqual([]);
        expect(stopExtensionHosts).not.toHaveBeenCalled();
    });

    it("empty window, Remove: nothing", async () => {
        open();
        await editing().removeFolders([ws.path("a")]);
        expect(workspace().configuration).toBeUndefined();
        expect(untitled()).toEqual([]);
    });

    it("the id of an untitled workspace is upstream's: the time plus a random part of a second", async () => {
        open();
        const now = vi.spyOn(Date, "now").mockReturnValue(5000);
        const random = vi.spyOn(Math, "random").mockReturnValue(0.25);
        try {
            await add("a");
        } finally {
            now.mockRestore();
            random.mockRestore();
        }
        expect(untitled()).toEqual(["5250"]);
    });

    it("folder window, Remove: an untitled workspace without folders", async () => {
        open(ws.path("a"));
        await editing().removeFolders([ws.path("a"), ws.path("b")]);
        expect(workspace().isUntitled).toBe(true);
        expect(folders()).toEqual([]);
        expect(stored(currentFile())).toEqual({ folders: [], settings: {} });
    });

    it("the store moves along, extensions stop first and still write to the old one", async () => {
        open(ws.path("a"));
        h.workbench.openFile(ws.path("a/one.txt"));
        const folderId = workspace().id;
        const idsAtStop: unknown[] = [];
        stopExtensionHosts.mockImplementation(() => {
            idsAtStop.push(workspace().id);
            return Promise.resolve();
        });
        await add("b");
        expect(idsAtStop).toEqual([folderId]);
        state.flushSync();
        const reopened = loadState(resolveUserDataPaths({ homedir: "/never", userDataDir: userData.dir }));
        reopened.openWorkspace(computeWorkspaceId(currentFile()));
        expect(reopened.get(OPEN_EDITORS_STATE)).toEqual(state.get(OPEN_EDITORS_STATE));
        expect(JSON.stringify(reopened.get(OPEN_EDITORS_STATE))).toContain("one.txt");
        reopened.dispose();
    });

    it("settings of the folder with the window scope go to the file, the others stay with the folder", async () => {
        settingsOfFolder = { "t.window": "w", "t.resource": "r", "t.unknown": 1 };
        open(ws.path("a"));
        await add("b");
        expect(stored(currentFile())).toMatchObject({ settings: { "t.window": "w" } });
        expect(JSON.stringify(stored(currentFile()))).not.toMatch(/t\.(resource|unset|unknown)/u);
    });

    it("the profile of the window goes with the workspace and is forgotten with the untitled one", async () => {
        open(ws.path("a"));
        const profiles = h.container.get(IUserDataProfilesServiceDIToken);
        const work = await profiles.createNamedProfile("Work");
        Object.assign(h.container.get(IUserDataProfileServiceDIToken), { currentProfile: work });
        await add("b");
        const key = profileWorkspaceKeyOf(currentFile());
        expect(profiles.getProfileForWorkspace(key)?.id).toBe(work.id);
        await saveAs("w.code-workspace");
        expect(profiles.getProfileForWorkspace(key)?.id).not.toBe(work.id);
        expect(profiles.getProfileForWorkspace(profileWorkspaceKeyOf(currentFile()))?.id).toBe(work.id);
    });

    it.each([
        ["empty window", undefined, { folders: [] }],
        ["folder window", "a", { folders: [{ path: "../a" }], settings: {} }],
    ])("%s, Save As: the saved file at once, no untitled one", async (_name, folder, content) => {
        open(folder === undefined ? undefined : ws.path(folder));
        await saveAs("saved/new.code-workspace");
        expect(currentFile()).toBe(ws.path("saved/new.code-workspace"));
        expect(workspace().isUntitled).toBe(false);
        expect(stored(currentFile())).toEqual(content);
        expect(untitled()).toEqual([]);
        expect(screen().toLowerCase()).toContain("new (workspace)");
    });

    it("untitled, Save As: relative paths in the saved file, the untitled one and its store are gone", async () => {
        open(ws.path("a"));
        await add("b");
        const store = resolveWorkspaceStorageDir(workspaceStorageDir, computeWorkspaceId(currentFile()));
        state.flushSync();
        expect(fs.existsSync(store)).toBe(true);
        await saveAs("saved/new.code-workspace");
        expect(stored(currentFile())).toEqual({ folders: [{ path: "../a" }, { path: "../b" }], settings: {} });
        expect(folders()).toEqual([ws.path("a"), ws.path("b")]);
        expect(untitled()).toEqual([]);
        expect(fs.existsSync(store)).toBe(false);
        expect(notifications()).toEqual([]);
    });

    it("saved, Save As elsewhere: the new file is open, the old one stays, comments are kept", async () => {
        const old = await openSaved();
        const before = fs.readFileSync(old, "utf-8");
        await saveAs("copy.code-workspace");
        expect(currentFile()).toBe(ws.path("copy.code-workspace"));
        expect(fs.readFileSync(currentFile(), "utf-8")).toBe(before.replace("../a", "a"));
        expect(fs.readFileSync(old, "utf-8")).toBe(before);
        expect(workspace().folders.map((folder) => folder.name)).toEqual(["Front"]);
    });

    it("saved, Save As elsewhere: an absolute path the user wrote stays absolute", async () => {
        ws.writeFile("saved/w.code-workspace", JSON.stringify({ folders: [{ path: ws.path("a") }] }));
        await openSaved();
        await saveAs("copy.code-workspace");
        expect(stored(currentFile())).toEqual({ folders: [{ path: ws.path("a") }] });
    });

    it("saved, Save As over itself: untouched while it exists, recreated when gone, no restart", async () => {
        const file = await openSaved();
        const before = fs.readFileSync(file, "utf-8");
        await saveAs("saved/w.code-workspace");
        expect(fs.readFileSync(file, "utf-8")).toBe(before);
        fs.rmSync(file);
        await saveAs("saved/w.code-workspace");
        expect(stored(file)).toEqual({ folders: [{ name: "Front", path: "../a" }] });
        expect(currentFile()).toBe(file);
        expect(stopExtensionHosts).not.toHaveBeenCalled();
    });

    it("a file that cannot be written: an error, the window stays as it was", async () => {
        open(ws.path("a"));
        await saveAs("a/one.txt/new.code-workspace");
        expect(notifications()).toHaveLength(1);
        expect(workspace().configuration).toBeUndefined();
        expect(folders()).toEqual([ws.path("a")]);
        expect(stopExtensionHosts).not.toHaveBeenCalled();
    });

    it("a broken workspace file is not copied: upstream's message, no new file", async () => {
        const file = await openSaved();
        fs.writeFileSync(file, '{ "folders": [');
        await saveAs("copy.code-workspace");
        expect(notifications()).toEqual([expect.stringContaining("Unable to write into workspace configuration file")]);
        expect(fs.existsSync(ws.path("copy.code-workspace"))).toBe(false);
        expect(currentFile()).toBe(file);
    });

    it("the command asks where to save, and a cancel changes nothing", async () => {
        open(ws.path("a"));
        await h.commands.execute("workbench.action.saveWorkspaceAs");
        expect(saveDialog.shown.at(-1)?.options).toEqual({
            title: "Save Workspace",
            saveLabel: "Save",
            filters: [{ name: "Code Workspace", extensions: ["code-workspace"] }],
            defaultUri: Uri.file(ws.path("a/a.code-workspace")),
        });
        expect(workspace().configuration).toBeUndefined();
        saveDialog.answers.push(ws.path("picked.code-workspace"));
        await h.commands.execute("workbench.action.saveWorkspaceAs");
        expect(currentFile()).toBe(ws.path("picked.code-workspace"));
    });

    it("the suggested file: home when empty, the first folder when untitled, the file itself when saved", async () => {
        const suggested = async (): Promise<string | undefined> => {
            await editing().pickNewWorkspacePath();
            return saveDialog.shown.at(-1)?.options?.defaultUri?.fsPath;
        };
        open();
        expect(await suggested()).toBe(ws.path("workspace.code-workspace"));
        await add("a");
        expect(await suggested()).toBe(ws.path("a/a.code-workspace"));
        await saveAs("picked.code-workspace");
        expect(await suggested()).toBe(ws.path("picked.code-workspace"));
    });
});
