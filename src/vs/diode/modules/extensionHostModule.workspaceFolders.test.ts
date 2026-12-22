import * as fs from "node:fs";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { FakeFileWatcher } from "../../../TestUtils/configurationLayersFixture.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../base/common/uri.ts";
import { IConfigurationServiceDIToken } from "../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { IFileWatcherDIToken } from "../../platform/files/common/iFileWatcherDIToken.ts";
import { IWorkspaceContextServiceDIToken } from "../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { WorkspaceContextService } from "../../platform/workspace/common/workspaceContextService.ts";
import { FileDialogServiceDIToken } from "../../workbench/services/dialogs/browser/fileDialogService.ts";
import { ExtensionServiceDIToken } from "../../workbench/services/extensions/common/extensions.ts";
import { ExtensionHostDIToken } from "../../workbench/services/extensions/node/extensionHost.ts";
import { WorkspaceEditingServiceDIToken } from "../../workbench/services/workspaces/browser/workspaceEditingService.ts";

import { extensionHostModule, workspaceFileProvider } from "./extensionHostModule.ts";

/**
 * Who sends `workspace.foldersChanged` and on what: the real module over the workbench, up to the host's two entry
 * points. What they do to a live subprocess is `extensionHost.onDidChangeWorkspaceFolders.test.ts`.
 */
describe("extensionHostModule — folders of an open .code-workspace reach the extension host", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let file: string;
    let watcher: FakeFileWatcher;
    let log: string[];

    beforeEach(async () => {
        ws = createTempWorkspace({
            prefix: "diode-exthost-folders-",
            files: { "w.code-workspace": '{ "folders": [{ "path": "a" }, { "path": "b" }] }' },
        });
        file = ws.path("w.code-workspace");
        log = [];
        watcher = new FakeFileWatcher();
        h = createAppTestHarness({
            containerOverrides: (container) => {
                container.bind(
                    FileDialogServiceDIToken,
                    () => ({ showOpenDialog: () => Promise.resolve([Uri.file(ws.path("c"))]) }) as never,
                );
                container.bind(IFileWatcherDIToken, () => watcher);
                container.use(extensionHostModule, {
                    extensions: [],
                    registration: {
                        userPrefix: "UserExtensions/",
                        userExtensionsDir: ws.path("extensions"),
                        readBuiltinSource: () => Promise.reject(new Error("no such asset")),
                    },
                });
            },
        });
        const service = h.container.get(ExtensionServiceDIToken);
        const host = h.container.get(ExtensionHostDIToken);
        const folder = (name: string) => ({ path: ws.path(name), name });
        h.workbench.openWorkspaceFile(file, { folders: [folder("a"), folder("b")] });
        await service.start();
        vi.spyOn(host, "acceptWorkspaceFolders").mockImplementation(() => {
            log.push("folders");
            return Promise.resolve();
        });
        vi.spyOn(host, "restartForWorkspaceChange").mockImplementation(() => {
            log.push("restart");
            return Promise.resolve();
        });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    /** The test profile's configuration has no files to reread, so no such method either. */
    function onSettingsReload(reloadConfiguration: () => Promise<void>): void {
        Object.assign(h.container.get(IConfigurationServiceDIToken), { reloadConfiguration });
    }

    function onSetWorkspace(setWorkspace: (folders: readonly string[], file?: string) => Promise<void>): void {
        Object.assign(h.container.get(IConfigurationServiceDIToken), { setWorkspace });
    }

    async function editOnDisk(content: string): Promise<void> {
        fs.writeFileSync(file, content);
        watcher.fire(file);
        // An edit that changes nothing goes last in the service's queue.
        await h.container.get(WorkspaceEditingServiceDIToken).removeFolders([]);
    }

    it("Add Folder, Remove Folder and an edit of the file send the folders once each", async () => {
        await h.commands.execute("addRootFolder");
        expect(log).toEqual(["folders"]);
        await h.commands.execute("removeRootFolder", [ws.path("b")]);
        expect(log).toEqual(["folders", "folders"]);
        // The watcher reports our own write too: nothing new in it.
        watcher.fire(file);
        await editOnDisk('{ "folders": [{ "path": "a" }, { "path": "d" }] }');
        expect(log).toEqual(["folders", "folders", "folders"]);
    });

    it("another first folder restarts the host, whichever way it changed", async () => {
        await h.commands.execute("removeRootFolder", [ws.path("a")]);
        await editOnDisk('{ "folders": [{ "path": "d" }, { "path": "b" }] }');
        expect(log).toEqual(["restart", "restart"]);
    });

    it("settings of the same save come before the folders, as upstream", async () => {
        onSettingsReload(async () => {
            await Promise.resolve();
            log.push("settings");
        });
        await editOnDisk('{ "folders": [{ "path": "a" }], "settings": { "editor.tabSize": 8 } }');
        expect(log).toEqual(["settings", "folders"]);
    });

    it("the settings of the new folders come before the folders, after the file's own", async () => {
        onSettingsReload(() => {
            log.push("settings");
            return Promise.resolve();
        });
        onSetWorkspace(async (folders, configuration) => {
            await Promise.resolve();
            log.push(`${folders.map((folder) => path.basename(folder)).join()} of ${String(configuration)}`);
        });
        await h.commands.execute("addRootFolder");
        expect(log).toEqual(["settings", `a,b,c of ${file}`, "folders"]);
    });

    it("a workspace opened while the new folders' settings are being read wins over the old file's folders", async () => {
        const other = ws.writeFile("other.code-workspace", '{ "folders": [] }');
        onSetWorkspace(() => {
            h.workbench.openWorkspaceFile(other, { folders: [] });
            return Promise.resolve();
        });
        await editOnDisk('{ "folders": [{ "path": "a" }] }');
        expect(log).toEqual(["restart"]);
    });

    it("a workspace opened while the settings are being reread wins over the old file's folders", async () => {
        const other = ws.writeFile("other.code-workspace", '{ "folders": [] }');
        onSettingsReload(() => {
            h.workbench.openWorkspaceFile(other, { folders: [] });
            return Promise.resolve();
        });
        const setWorkspace = vi.fn(() => Promise.resolve());
        onSetWorkspace(setWorkspace);
        await editOnDisk('{ "folders": [{ "path": "a" }] }');
        expect(log).toEqual(["restart"]);
        // The layers of the workspace that is open now stay.
        expect(setWorkspace).not.toHaveBeenCalled();
    });

    it("entering another workspace stops the host under the old one, then restarts it", async () => {
        const context = h.container.get(IWorkspaceContextServiceDIToken);
        vi.spyOn(h.container.get(ExtensionHostDIToken), "stop").mockImplementation(() => {
            log.push(`stop in ${String(context.getWorkspace().configuration?.fsPath)}`);
            return Promise.resolve();
        });
        await h.container.get(WorkspaceEditingServiceDIToken).saveWorkspaceAs(Uri.file(ws.path("copy.code-workspace")));
        expect(log).toEqual([`stop in ${file}`, "restart"]);
    });

    it("extensions get the uri of the file, untitled:<id> until the workspace is saved", () => {
        const context = new WorkspaceContextService("/data/Workspaces");
        const workspaceFile = workspaceFileProvider(context);
        expect(workspaceFile()).toBeUndefined();
        context.setWorkspaceFile("/data/Workspaces/17/workspace.json", { folders: [] });
        expect(workspaceFile()).toBe("untitled:17");
        context.setWorkspaceFile("/repo/web.code-workspace", { folders: [] });
        expect(workspaceFile()).toBe("file:///repo/web.code-workspace");
    });
});
