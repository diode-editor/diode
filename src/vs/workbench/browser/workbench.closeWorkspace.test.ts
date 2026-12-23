import * as fs from "node:fs";
import * as path from "node:path";

import { Size } from "@tuidom/core/common/geometryPromitives";
import type { MenuItemEntry, PopupMenuElement } from "@tuidom/elements/menu/popupMenuElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { FakeTerminalSurface } from "../../../TestUtils/FakeTerminalSurface.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../base/common/uri.ts";
import { type IUserDataPaths, resolveUserDataPaths } from "../../platform/environment/node/userDataPaths.ts";
import { loadState, type StateService } from "../../platform/state/node/stateService.ts";
import { TerminalTitleSinkDIToken } from "../../platform/terminal/common/terminalTitleSink.ts";
import { IWorkspaceContextServiceDIToken } from "../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { loadWorkspaceFile } from "../../platform/workspace/common/workspaceFile.ts";
import {
    computeWorkspaceId,
    EMPTY_WINDOW_WORKSPACE_ID,
    resolveWorkspaceStorageDir,
} from "../../platform/workspace/common/workspaceId.ts";
import { WorkspaceFolderOpenerDIToken } from "../contrib/files/browser/fileActions.ts";
import { TerminalServiceDIToken } from "../contrib/terminal/browser/terminalService.ts";
import type { ITerminalSessionOptions } from "../contrib/terminal/common/terminalSessionFactory.ts";
import { TerminalSessionFactoryDIToken } from "../contrib/terminal/common/terminalSessionFactory.ts";
import { DialogServiceDIToken } from "../services/dialogs/browser/dialogService.ts";
import { WorkspaceEditingServiceDIToken } from "../services/workspaces/browser/workspaceEditingService.ts";

import type { QuickPickElement } from "./parts/quickinput/quickPickElement.ts";

const CLOSE = "workbench.action.closeFolder";
const OPEN_CONFIG = "workbench.action.openWorkspaceConfigFile";

describe("Workbench — Close Workspace and Open Workspace Configuration File", () => {
    let ws: ITempWorkspace;
    let userData: ITempWorkspace;
    let paths: IUserDataPaths;
    let state: StateService;
    let h: IAppHarness;
    let titles: string[];
    let terminals: ITerminalSessionOptions[];

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-close-",
            files: { "a/one.txt": "1", "b/two.txt": "2", "w.code-workspace": '{ "folders": [{ "path": "a" }] }' },
        });
        userData = createTempWorkspace({ prefix: "diode-close-home-" });
        paths = resolveUserDataPaths({ homedir: "/never", userDataDir: userData.dir });
        state = loadState(paths);
        titles = [];
        terminals = [];
        h = createAppTestHarness({
            size: new Size(100, 30),
            stateService: state,
            environment: {
                userHome: ws.dir,
                workspaceStorageDir: paths.workspaceStorageDir,
                untitledWorkspacesHome: paths.untitledWorkspacesHome,
            },
            containerOverrides: (container) => {
                container.bind(TerminalTitleSinkDIToken, () => (title: string) => {
                    titles.push(title);
                });
                container.bind(TerminalSessionFactoryDIToken, () => (options: ITerminalSessionOptions) => {
                    terminals.push(options);
                    return new FakeTerminalSurface();
                });
            },
        });
    });

    afterEach(() => {
        h.dispose();
        state.dispose();
        ws.dispose();
        userData.dispose();
    });

    const context = () => h.container.get(IWorkspaceContextServiceDIToken);
    const run = (id: string): Promise<unknown> => Promise.resolve(h.commands.execute(id));
    const storeOf = (id: string): string =>
        fs.readFileSync(path.join(resolveWorkspaceStorageDir(paths.workspaceStorageDir, id), "state.json"), "utf-8");

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    async function shown(text: string): Promise<void> {
        await vi.waitFor(() => {
            expect(screen()).toContain(text);
        });
    }

    async function openFolder(): Promise<void> {
        await h.container.get(WorkspaceFolderOpenerDIToken).setWorkspaceFolder(ws.path("a"));
        await shown("one.txt");
    }

    async function openWorkspace(): Promise<string> {
        const file = ws.path("w.code-workspace");
        h.workbench.openWorkspaceFile(file, await loadWorkspaceFile(file, (p) => fs.promises.readFile(p, "utf-8")));
        return file;
    }

    async function openUntitled(): Promise<string> {
        await openFolder();
        await h.container.get(WorkspaceEditingServiceDIToken).addFolder(Uri.file(ws.path("b")));
        return context().getWorkspace().configuration?.fsPath ?? "";
    }

    function fileMenu(): (string | null)[] {
        h.testApp.sendKey("Alt+f");
        const popup = h.testApp.querySelector("PopupMenuElement") as PopupMenuElement;
        const labels = popup.entries.map((e) => (e.type === "separator" ? null : (e as MenuItemEntry).label));
        h.testApp.sendKey("Escape");
        return labels;
    }

    it("a folder: the window is empty, with the welcome of one instead of the tree, and Open Folder works again", async () => {
        await openFolder();
        expect(titles.at(-1)).toBe("a - Diode");
        await run(CLOSE);

        expect(context().getWorkspace()).toEqual({ id: null, folders: [] });
        expect(titles.at(-1)).toBe("Diode");
        expect(screen()).not.toContain("one.txt");
        expect(screen()).toContain("You have not yet opened a");
        expect(screen()).toContain("[ Open Folder ]");
        expect(h.testApp.querySelector("#paneHeader-workbench-explorer-fileView")?.inspectState()).toMatchObject({
            title: "NO FOLDER OPENED",
        });

        await openFolder();
        expect(screen()).not.toContain("You have not yet opened a");
    });

    it("a workspace file: the welcome is the one of an empty window, not of a workspace without folders", async () => {
        await openWorkspace();
        await shown("one.txt");
        await run(CLOSE);
        expect(context().getWorkbenchState()).toBe("empty");
        expect(screen()).toContain("You have not yet opened a");
        expect(screen()).not.toContain("Add Folder");
    });

    it("the tabs stay, and from now on the state goes to the store of the empty window", async () => {
        await openFolder();
        h.workbench.openFile(ws.path("a/one.txt"));
        await run(CLOSE);
        expect(h.activeEditor().uri.fsPath).toBe(ws.path("a/one.txt"));

        h.workbench.openFile(ws.path("b/two.txt"));
        state.flushSync();
        expect(storeOf(EMPTY_WINDOW_WORKSPACE_ID)).toContain("two.txt");
        expect(storeOf(computeWorkspaceId(ws.path("a")))).toContain("one.txt");
        expect(storeOf(computeWorkspaceId(ws.path("a")))).not.toContain("two.txt");
    });

    it("an open terminal lives on, a new one starts in the process cwd", async () => {
        await openFolder();
        const service = h.container.get(TerminalServiceDIToken);
        const instance = service.newTerminal();
        await run(CLOSE);
        expect(service.getInstances()).toContain(instance);
        service.newTerminal();
        expect(terminals.map((options) => options.cwd)).toEqual([ws.path("a"), process.cwd()]);
    });

    it("closed with the focus in the tree: Show Explorer focuses the button of the welcome", async () => {
        await openFolder();
        await run("workbench.view.explorer");
        expect(screen()).toContain("one.txt");
        await run(CLOSE);
        screen();
        await run("workbench.view.explorer");
        expect(h.testApp.focusedElement?.constructor.name).toBe("ButtonElement");
    });

    it("an untitled workspace asks first: Cancel leaves everything, Don't Save closes and deletes it", async () => {
        const file = await openUntitled();
        const dialog = () => h.container.get(DialogServiceDIToken).getOpenConfirmSaveDialog();
        const cancelled = run(CLOSE);
        await shown("Do you want to save your workspace");
        dialog()?.onCancel?.();
        await cancelled;
        expect(context().getWorkspace().configuration?.fsPath).toBe(file);
        await shown("two.txt");

        const closed = run(CLOSE);
        await shown("Do you want to save your workspace");
        dialog()?.onDontSave?.();
        await closed;
        expect(context().getWorkbenchState()).toBe("empty");
        expect(fs.existsSync(file)).toBe(false);
        // The store is on disk again, not in memory as while the workspace was being deleted.
        h.workbench.openFile(ws.path("a/one.txt"));
        state.flushSync();
        expect(storeOf(EMPTY_WINDOW_WORKSPACE_ID)).toContain("one.txt");
    });

    it("the File menu names what is closed, between Close Editor and Exit; in an empty window there is nothing", async () => {
        const labels = (): (string | null)[] => {
            const all = fileMenu();
            return all.slice(all.indexOf("Close Editor"));
        };
        expect(labels()).toEqual(["Close Editor", null, "Reload Window", "Exit"]);
        await openFolder();
        expect(labels()).toEqual(["Close Editor", "Close Folder", null, "Reload Window", "Exit"]);
        await openWorkspace();
        expect(labels()).toEqual(["Close Editor", "Close Workspace", null, "Reload Window", "Exit"]);
    });

    it("the palette offers each command only where it applies", async () => {
        const offered = (): string[] => {
            h.testApp.sendKey("F1");
            const titles = ["Workspaces: Close Workspace", "Workspaces: Open Workspace Configuration File"];
            return titles.filter((title) => {
                const palette = h.testApp.querySelector("QuickPickElement") as QuickPickElement;
                // One letter short: the query itself must not match on the screen.
                const query = `>${title.slice(0, -1)}`;
                palette.setQuery(query);
                palette.onQueryChange?.(query);
                return screen().includes(title);
            });
        };
        expect(offered()).toEqual([]);
        h.testApp.sendKey("Escape");
        await openFolder();
        expect(offered()).toEqual(["Workspaces: Close Workspace"]);
        h.testApp.sendKey("Escape");
        await openWorkspace();
        expect(offered()).toEqual(["Workspaces: Close Workspace", "Workspaces: Open Workspace Configuration File"]);
    });

    it("the workspace file opens in a tab, also that of an untitled workspace", async () => {
        const saved = await openWorkspace();
        await run(OPEN_CONFIG);
        expect(h.activeEditor().uri.fsPath).toBe(saved);
        expect(screen()).toContain('"folders"');

        const untitled = await openUntitled();
        await run(OPEN_CONFIG);
        expect(h.activeEditor().uri.fsPath).toBe(untitled);
    });
});
