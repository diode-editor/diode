import * as fs from "node:fs";

import { parse as parseJsonc } from "jsonc-parser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { fileDialogDriver } from "../../../TestUtils/fileDialogDriver.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { resolveUserDataPaths } from "../../platform/environment/node/userDataPaths.ts";
import { loadState, type StateService } from "../../platform/state/node/stateService.ts";
import { IWorkspaceContextServiceDIToken } from "../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { loadWorkspaceFile } from "../../platform/workspace/common/workspaceFile.ts";
import { ExtensionHostStopperDIToken } from "../services/extensions/common/extensions.ts";

/** The real dialog, typed into: upstream normalizes the typed path (`filePickBoxValue`), so `x/../a` is `a`. */
describe("Workbench — a path with `..` typed into the workspace dialogs", () => {
    let ws: ITempWorkspace;
    let userData: ITempWorkspace;
    let state: StateService;
    let untitledWorkspacesHome: string;
    let h: IAppHarness;
    const stopExtensionHosts = vi.fn(() => Promise.resolve());

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-typed-path-",
            files: {
                "a/one.txt": "1",
                "b/two.txt": "2",
                "w.code-workspace": '{ "folders": [{ "path": "a" }] }',
            },
        });
        userData = createTempWorkspace({ prefix: "diode-typed-path-home-" });
        stopExtensionHosts.mockClear();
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
        untitledWorkspacesHome = paths.untitledWorkspacesHome;
        h = createAppTestHarness({
            workspaceFolder,
            stateService: state,
            environment: {
                userHome: ws.dir,
                workspaceStorageDir: paths.workspaceStorageDir,
                untitledWorkspacesHome,
            },
            containerOverrides: (container) => {
                container.bind(ExtensionHostStopperDIToken, () => ({ stopExtensionHosts }));
            },
        });
    }

    async function openSaved(): Promise<string> {
        open();
        const file = ws.path("w.code-workspace");
        h.workbench.openWorkspaceFile(file, await loadWorkspaceFile(file, (p) => fs.promises.readFile(p, "utf-8")));
        return file;
    }

    const workspace = () => h.container.get(IWorkspaceContextServiceDIToken).getWorkspace();

    /** Runs the command, answers its dialog and the question about overwriting, waits for the command to end. */
    async function answer(command: string, title: string, typed: string): Promise<void> {
        let done = false;
        const running = Promise.resolve(h.commands.execute(command)).then(() => {
            done = true;
        });
        const dialog = fileDialogDriver(h);
        await dialog.settle({ title });
        dialog.replaceQuery(typed);
        dialog.key("Enter");
        await vi.waitFor(() => {
            if (!done && String(dialog.state().title).includes("already exists")) dialog.key("Enter");
            expect(done).toBe(true);
        });
        await running;
    }

    const addFolder = (typed: string) => answer("workbench.action.addRootFolder", "Add Folder to Workspace", typed);
    const saveAs = (typed: string) => answer("workbench.action.saveWorkspaceAs", "Save Workspace", typed);

    it("folder window, Add Folder of the open folder: nothing", async () => {
        open(ws.path("a"));
        await addFolder(`${ws.dir}/b/../a/`);
        expect(workspace().configuration).toBeUndefined();
        expect(fs.existsSync(untitledWorkspacesHome) ? fs.readdirSync(untitledWorkspacesHome) : []).toEqual([]);
        expect(stopExtensionHosts).not.toHaveBeenCalled();
    });

    it("workspace window, Add Folder of a folder it already has: the file is not written", async () => {
        const file = await openSaved();
        await addFolder(`${ws.dir}/b/../a/`);
        expect(parseJsonc(fs.readFileSync(file, "utf-8"))).toEqual({ folders: [{ path: "a" }] });
    });

    it("saved workspace, Save As over itself: extensions are not restarted", async () => {
        await openSaved();
        await saveAs(`${ws.dir}/b/../w.code-workspace`);
        expect(stopExtensionHosts).not.toHaveBeenCalled();
    });

    it("control: the same answers without `..`", async () => {
        await openSaved();
        await addFolder(`${ws.dir}/a/`);
        await saveAs(`${ws.dir}/w.code-workspace`);
        expect(stopExtensionHosts).not.toHaveBeenCalled();
        expect(parseJsonc(fs.readFileSync(ws.path("w.code-workspace"), "utf-8"))).toEqual({
            folders: [{ path: "a" }],
        });
    });
});
