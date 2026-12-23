// A `.code-workspace` window over the real settings files: every folder's launch.json and the `launch` block of the
// workspace file, the selection by folder, and folders added and removed.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ensureNoDisposablesAreLeakedInTestSuite } from "../../../../../TestUtils/disposableLeaks.ts";
import { type MockStateService, mockStateService } from "../../../../../TestUtils/mockDebug.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../../../base/common/uri.ts";
import {
    type ConfigurationService,
    loadConfiguration,
} from "../../../../platform/configuration/node/configurationService.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { resolveUserDataPaths } from "../../../../platform/environment/node/userDataPaths.ts";
import { WorkspaceContextService } from "../../../../platform/workspace/common/workspaceContextService.ts";
import type { IAdapterManager } from "../common/debug.ts";

import { ConfigurationManager } from "./debugConfigurationManager.ts";
import { NO_DEBUG_EXTENSIONS } from "./debugService.ts";

const disposables = ensureNoDisposablesAreLeakedInTestSuite();

function launchJson(...names: string[]): string {
    return JSON.stringify({ configurations: names.map((name) => ({ name, type: "synthetic", request: "launch" })) });
}

describe("ConfigurationManager — several folders", () => {
    let ws: ITempWorkspace;
    let configuration: ConfigurationService;
    let workspace: WorkspaceContextService;
    let state: MockStateService;
    let lastActive: string;
    let applied: Promise<void>;
    let restored: PromiseWithResolvers<void>;

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-launch-roots-",
            files: {
                "a/.diode/launch.json": launchJson("Run", "Only a"),
                "b/.diode/launch.json": launchJson("Run", "Only b"),
                "c/readme.txt": "",
                "w.code-workspace": `{ "folders": [], "launch": ${launchJson("Shared")} }`,
            },
        });
        state = mockStateService();
        lastActive = "a";
        applied = Promise.resolve();
        restored = Promise.withResolvers();
    });

    afterEach(() => {
        ws.dispose();
    });

    const uri = (folder: string) => Uri.file(ws.path(folder));

    function open(...folders: string[]): void {
        workspace.setWorkspaceFile(ws.path("w.code-workspace"), {
            folders: folders.map((name) => ({ path: ws.path(name), name })),
        } as never);
    }

    /** Add/Remove Folder (`WorkspaceEditingService`): the settings are read first. */
    async function changeFolders(...folders: string[]): Promise<void> {
        await configuration.setWorkspace(folders.map(ws.path), ws.path("w.code-workspace"));
        open(...folders);
    }

    async function create(openWindow: () => void): Promise<ConfigurationManager> {
        workspace = new WorkspaceContextService();
        openWindow();
        const window = () => {
            const { folders, configuration: file } = workspace.getWorkspace();
            return { folders: folders.map((f) => f.uri.fsPath), configuration: file?.fsPath };
        };
        configuration = disposables.add(
            await loadConfiguration(
                resolveUserDataPaths({ homedir: "/never", userDataDir: ws.path("user") }),
                undefined,
                undefined,
                undefined,
                window(),
            ),
        );
        // As main.ts: the settings are read after the event, unless `changeFolders` has done it.
        disposables.add(
            workspace.onDidChangeWorkspaceFolders(() => {
                const { folders, configuration: file } = window();
                applied = configuration.setWorkspace(folders, file);
            }),
        );
        return disposables.add(
            new ConfigurationManager(
                { activateDebuggers: () => Promise.resolve() } as Partial<IAdapterManager> as never,
                {
                    configuration,
                    workspace,
                    history: { getLastActiveWorkspaceRoot: () => uri(lastActive) },
                    editorsRestored: restored.promise,
                    state,
                    contextKeys: new ContextKeyService(),
                    files: {} as never,
                    openEditor: vi.fn(),
                    userSettings: { resource: Uri.file("/user/settings.json"), open: vi.fn() },
                    extensions: NO_DEBUG_EXTENSIONS,
                    pickLate: vi.fn(),
                },
            ),
        );
    }

    function selected(manager: ConfigurationManager): (string | undefined)[] {
        return [manager.selectedConfiguration.launch?.name, manager.selectedConfiguration.name];
    }

    function names(manager: ConfigurationManager): string[] {
        return manager.getAllConfigurations().map(({ launch, name }) => `${launch.name}: ${name}`);
    }

    it("lists the configurations of every folder and of the workspace file; an edit of one file changes only its own", async () => {
        const manager = await create(() => {
            open("a", "b");
        });
        expect(names(manager)).toEqual(["a: Run", "a: Only a", "b: Run", "b: Only b", "workspace: Shared"]);

        await configuration.updateValue("launch.configurations", [], "workspaceFolder", uri("b"));

        expect(names(manager)).toEqual(["a: Run", "a: Only a", "workspace: Shared"]);
    });

    it("without a selection takes the last active folder's; without configurations there, the first launch that has some", async () => {
        lastActive = "b";
        const manager = await create(() => {
            open("a", "b", "c");
        });
        expect(selected(manager)).toEqual(["b", "Run"]);

        lastActive = "c";
        await manager.selectConfiguration(undefined);
        expect(selected(manager)).toEqual(["a", "Run"]);
    });

    it("without a stored selection the folder is that of the file open after the start, unless the user selects first", async () => {
        const manager = await create(() => {
            open("a", "b");
        });
        expect(selected(manager)).toEqual(["a", "Run"]);
        lastActive = "b";
        restored.resolve();
        await restored.promise;
        expect(selected(manager)).toEqual(["b", "Run"]);

        state.values.clear();
        restored = Promise.withResolvers();
        const chosen = await create(() => {
            open("a", "b");
        });
        await chosen.selectConfiguration(chosen.getLaunch(uri("a")), "Only a");
        lastActive = "b";
        restored.resolve();
        await restored.promise;
        expect(selected(chosen)).toEqual(["a", "Only a"]);
    });

    it("the same name in two folders is remembered with its folder", async () => {
        const manager = await create(() => {
            open("a", "b");
        });
        await manager.selectConfiguration(manager.getLaunch(uri("b")), "Run");

        const reopened = await create(() => {
            open("a", "b");
        });
        restored.resolve();
        await restored.promise;

        expect(selected(reopened)).toEqual(["b", "Run"]);
    });

    it("an edit of any launch.json keeps the selected configuration of another folder than the active one", async () => {
        const manager = await create(() => {
            open("a", "b");
        });
        await manager.selectConfiguration(manager.getLaunch(uri("b")), "Run");

        await configuration.updateValue("launch.version", "0.2.0", "workspaceFolder", uri("a"));
        expect(selected(manager)).toEqual(["b", "Run"]);

        const renamed: unknown = JSON.parse(launchJson("Renamed"));
        await configuration.updateValue("launch", renamed, "workspaceFolder", uri("b"));
        expect(selected(manager)).toEqual(["a", "Run"]);
    });

    it("a stored dynamic configuration is not replaced by the default one after the start", async () => {
        state.values.set("debug.selectedconfigname", "Generated");
        state.values.set("debug.selectedtype", "synthetic");
        const manager = await create(() => {
            open("a", "b");
        });

        restored.resolve();
        await vi.waitFor(() => {
            expect(manager.selectedConfiguration.type).toBe("synthetic");
        });

        expect(manager.selectedConfiguration.name).toBe("Generated");
    });

    it("the workspace file's configuration stays selected over an edit; it is not taken for the user's", async () => {
        const manager = await create(() => {
            open("a", "b");
        });
        await configuration.updateValue("launch", JSON.parse(launchJson("Shared")), "user");
        await manager.selectConfiguration(manager.getLaunches()[2], "Shared");

        await configuration.updateValue("launch.version", "0.2.0", "workspaceFolder", uri("a"));
        expect(selected(manager)).toEqual(["workspace", "Shared"]);

        await manager.selectConfiguration(manager.getLaunches()[3], "Shared");
        await configuration.updateValue("launch.version", "0.3.0", "workspaceFolder", uri("a"));
        expect(selected(manager)).toEqual(["user settings", "Shared"]);
    });

    it("an added and a removed folder: the list follows, the selection stays until its folder goes", async () => {
        const manager = await create(() => {
            open("a", "c");
        });
        await manager.selectConfiguration(manager.getLaunch(uri("a")), "Only a");
        lastActive = "c";
        const changed = vi.fn();
        disposables.add(manager.onDidSelectConfiguration(changed));

        await changeFolders("c", "a", "b");
        expect(names(manager)).toEqual(["a: Run", "a: Only a", "b: Run", "b: Only b", "workspace: Shared"]);
        expect(selected(manager)).toEqual(["a", "Only a"]);
        expect(manager.selectedConfiguration.launch).toBe(manager.getLaunch(uri("a")));
        expect(changed).toHaveBeenCalled();

        await changeFolders("c", "b");
        expect(selected(manager)).toEqual(["b", "Run"]);
        expect(state.values.get("debug.selectedroot")).toBe(Uri.file(ws.path("b/.diode/launch.json")).toString());
    });

    it("a folder window that becomes a workspace keeps its selection", async () => {
        const manager = await create(() => {
            workspace.setWorkspaceFolder(ws.path("a"));
        });
        await manager.selectConfiguration(manager.getLaunch(uri("a")), "Only a");

        lastActive = "b";
        open("b", "a");
        await applied;

        expect(selected(manager)).toEqual(["a", "Only a"]);
        expect(state.values.get("debug.selectedconfigname")).toBe("Only a");
    });

    it("what the user selects while it becomes one is not given up for the earlier selection", async () => {
        const manager = await create(() => {
            workspace.setWorkspaceFolder(ws.path("a"));
        });
        await configuration.updateValue("launch", JSON.parse(launchJson("Mine")), "user");
        await manager.selectConfiguration(manager.getLaunch(uri("a")), "Only a");

        open("a", "b");
        await manager.selectConfiguration(manager.getLaunches().at(-1), "Mine");
        await applied;

        expect(selected(manager)).toEqual(["user settings", "Mine"]);
    });
});
