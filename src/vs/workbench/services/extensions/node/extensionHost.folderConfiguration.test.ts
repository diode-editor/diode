import * as fs from "node:fs";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { ConfigurationRegistry } from "../../../../platform/configuration/common/configurationRegistry.ts";
import {
    type ConfigurationService,
    loadConfiguration,
} from "../../../../platform/configuration/node/configurationService.ts";
import { resolveUserDataPaths } from "../../../../platform/environment/node/userDataPaths.ts";

const ID = "test.folderConfiguration";
const KEY = "test.folder.size";

describe("ExtensionHost — settings of several workspace folders (subprocess ↔ settings.json)", () => {
    let userData: ITempWorkspace;
    let repo: ITempWorkspace;
    let service: ConfigurationService;
    let harness: IExtensionHarness | undefined;

    beforeEach(() => {
        userData = createTempWorkspace({ prefix: "diode-ext-folders-user-" });
        repo = createTempWorkspace({
            prefix: "diode-ext-folders-",
            files: {
                "web.code-workspace": JSON.stringify({ folders: [], settings: { [KEY]: 1 } }),
                "a/.diode/settings.json": JSON.stringify({ [KEY]: 2 }),
                "b/.diode/settings.json": JSON.stringify({ [KEY]: 3 }),
                "c/.diode/settings.json": JSON.stringify({ [KEY]: 4 }),
            },
        });
    });

    afterEach(async () => {
        await harness?.dispose();
        harness = undefined;
        service.dispose();
        userData.dispose();
        repo.dispose();
    });

    async function start(folders: readonly string[], options: { readonly file: boolean }): Promise<void> {
        const registry = new ConfigurationRegistry();
        registry.registerExtensionConfiguration(ID, { [KEY]: { default: 0, scope: "resource" } });
        const paths = folders.map((folder) => repo.path(folder));
        const file = repo.path("web.code-workspace");
        service = await loadConfiguration(
            resolveUserDataPaths({ homedir: "/never", userDataDir: userData.dir }),
            undefined,
            undefined,
            registry,
            options.file ? { folders: paths, configuration: file } : { folders: paths },
        );
        const fixture = extensionFixture(ID, "folderConfiguration.cjs");
        const manifest = {
            ...fixture.manifest,
            contributes: { configuration: { properties: { [KEY]: { default: 0, scope: "resource" } } } },
        };
        harness = await createExtensionTestHarness({
            extensions: [{ ...fixture, manifest }],
            workspaceFolders: paths,
            extensionConfigurationService: service,
            activateEvents: options.file ? [] : ["*"],
        });
        if (options.file) {
            await openFolders(folders);
            await harness.host.activateByEvent("*");
        }
    }

    /** As the app does it: the settings of the new set first, then the folders. */
    async function openFolders(folders: readonly string[]): Promise<void> {
        const file = repo.path("web.code-workspace");
        await service.setWorkspace(
            folders.map((folder) => repo.path(folder)),
            file,
        );
        await harness?.setWorkspaceFile(
            file,
            folders.map((name) => ({ path: repo.path(name), name })),
        );
    }

    function run(command: string, ...args: unknown[]): Promise<unknown> {
        return harness?.commandRegistry.execute(`test.folder.${command}`, ...args) as Promise<unknown>;
    }

    function settingsOf(file: string): unknown {
        return JSON.parse(fs.readFileSync(repo.path(file), "utf-8"));
    }

    it("[api:workspace.getConfiguration] [api:WorkspaceConfiguration.inspect] the scope's folder gives the value; without a scope, or outside — the workspace", async () => {
        await start(["a", "b"], { file: true });

        expect(await run("read", repo.path("a/x.ts"))).toEqual({
            value: 2,
            workspaceValue: 1,
            workspaceFolderValue: 2,
        });
        expect(await run("read", repo.path("b/x.ts"))).toMatchObject({ value: 3, workspaceFolderValue: 3 });
        const outside = { value: 1, workspaceValue: 1, workspaceFolderValue: null };
        expect(await run("read", null)).toEqual(outside);
        expect(await run("read", repo.path("c/x.ts"))).toEqual(outside);
        expect(await run("readFolders")).toEqual([2, 3]);
    });

    it("[api:ConfigurationTarget.WorkspaceFolder] [api:WorkspaceConfiguration.update] a write goes to the file of the scope's folder, and get() sees it at once", async () => {
        await start(["a", "b"], { file: true });
        expect(await run("update", repo.path("b/x.ts"), 30, "WorkspaceFolder")).toEqual({
            same: 30,
            value: 30,
            workspaceValue: 1,
            workspaceFolderValue: 30,
        });
        // Without a target a `resource` setting with a resource goes to the folder too.
        expect(await run("update", repo.path("b/x.ts"), 31, null)).toMatchObject({ same: 31, value: 31 });
        expect(settingsOf("b/.diode/settings.json")).toEqual({ [KEY]: 31 });
        expect(settingsOf("a/.diode/settings.json")).toEqual({ [KEY]: 2 });
        // Without a resource — to the workspace file.
        expect(await run("update", null, 10, null)).toMatchObject({ value: 10, workspaceValue: 10 });
        expect(settingsOf("web.code-workspace")).toEqual({ folders: [], settings: { [KEY]: 10 } });

        expect(await run("update", null, 5, "WorkspaceFolder")).toEqual({
            error: "Unable to write to Folder Settings because no resource is provided.",
        });
    });

    it("[api:ConfigurationChangeEvent.affectsConfiguration] only the resources whose value changed are affected", async () => {
        await start(["a", "b"], { file: true });
        await run("watch", [repo.path("a/x.ts"), repo.path("b/x.ts"), repo.path("c/x.ts")]);
        await run("events");

        await run("update", repo.path("a/x.ts"), 20, "WorkspaceFolder");
        expect(await run("events")).toEqual([{ settings: true, scopes: [true, false, false] }]);
        // Both folders have their own value over the workspace's.
        await run("update", null, 10, null);
        expect(await run("events")).toEqual([{ settings: true, scopes: [false, false, true] }]);
    });

    it("[api:workspace.onDidChangeWorkspaceFolders] the settings of an added folder are there when the event fires; a nested one without settings leaves the outer's", async () => {
        await start(["a"], { file: true });
        await run("events");

        await openFolders(["a", "c"]);
        expect(await run("events")).toEqual([{ settings: true, scopes: [] }, { added: [4] }]);
        // Nothing in the settings changed, so the folders event alone brings the new set.
        await openFolders(["a", "c", "a/lib"]);
        expect(await run("events")).toEqual([{ added: [1] }]);
    });

    it("[api:ConfigurationTarget.WorkspaceFolder] a workspace file without folders is an open workspace: the refusal is about the resource", async () => {
        await start([], { file: true });
        const refusal = { error: "Unable to write to Folder Settings because no resource is provided." };

        expect(await run("update", repo.path("a/x.ts"), 5, "WorkspaceFolder")).toEqual(refusal);
        // Without a target a `resource` setting with a resource is derived to the folder, and there is none.
        expect(await run("update", repo.path("a/x.ts"), 5, null)).toEqual(refusal);
        expect(await run("update", null, 5, "WorkspaceFolder")).toEqual(refusal);
        // The workspace itself stays writable.
        expect(await run("update", null, 5, "Workspace")).toMatchObject({ value: 5, workspaceValue: 5 });
        expect(settingsOf("web.code-workspace")).toEqual({ folders: [], settings: { [KEY]: 5 } });
    });

    it("a folder window: with a resource workspaceFolderValue is workspaceValue, without one there is none", async () => {
        await start(["a"], { file: false });

        expect(await run("read", repo.path("a/x.ts"))).toEqual({
            value: 2,
            workspaceValue: 2,
            workspaceFolderValue: 2,
        });
        expect(await run("read", null)).toEqual({ value: 2, workspaceValue: 2, workspaceFolderValue: null });
    });
});
