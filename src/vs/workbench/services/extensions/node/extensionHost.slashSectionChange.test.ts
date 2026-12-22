import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeFileWatcher } from "../../../../../TestUtils/configurationLayersFixture.ts";
import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { ConfigurationRegistry } from "../../../../platform/configuration/common/configurationRegistry.ts";
import { loadConfiguration } from "../../../../platform/configuration/node/configurationService.ts";
import { resolveUserDataPaths } from "../../../../platform/environment/node/userDataPaths.ts";

const ID = "test.readsSlashSection";

interface IRead {
    readonly unifiedWorkspaceValue: unknown;
    readonly unifiedValue: unknown;
    readonly typescript: unknown;
}

// `js/ts.suggest.paths` (#1325): the user adds or removes it in .diode/settings.json while the editor runs, next to
// `typescript.suggest.paths: false`. Upstream re-reads the setting on every completion, so the change applies at once.
describe("ExtensionHost — a `js/ts.*` key added to or removed from .diode/settings.json at runtime (subprocess)", () => {
    let userData: ITempWorkspace;
    let folder: ITempWorkspace;

    beforeEach(() => {
        userData = createTempWorkspace({ prefix: "diode-ext-slash-user-" });
        folder = createTempWorkspace({ prefix: "diode-ext-slash-ws-" });
    });

    afterEach(() => {
        userData.dispose();
        folder.dispose();
    });

    async function withHarness(
        initial: Record<string, unknown>,
        run: (harness: IExtensionHarness, watcher: FakeFileWatcher) => Promise<void>,
    ): Promise<void> {
        folder.writeFile(".diode/settings.json", JSON.stringify(initial));
        const registry = new ConfigurationRegistry();
        registry.registerExtensionConfiguration("vscode.diode-lsp-typescript", {
            "js/ts.suggest.paths": { default: true },
            "typescript.suggest.paths": { default: true },
        });
        const watcher = new FakeFileWatcher();
        const service = await loadConfiguration(
            resolveUserDataPaths({ homedir: "/never", userDataDir: userData.dir }),
            undefined,
            watcher,
            registry,
            { folders: [folder.dir] },
        );
        const harness = await createExtensionTestHarness({
            extensions: [extensionFixture(ID, "readsSlashSection.cjs")],
            workspaceFolders: [folder.dir],
            extensionConfigurationService: service,
        });
        try {
            await run(harness, watcher);
        } finally {
            await harness.dispose();
            service.dispose();
        }
    }

    function writeSettings(watcher: FakeFileWatcher, settings: Record<string, unknown>): void {
        folder.writeFile(".diode/settings.json", JSON.stringify(settings));
        watcher.fire(folder.path(".diode/settings.json"));
    }

    function read(harness: IExtensionHarness): Promise<IRead> {
        return harness.commandRegistry.execute("test.slashSection.read") as Promise<IRead>;
    }

    it("[api:WorkspaceConfiguration.inspect] adding `js/ts.suggest.paths: true` shows up in inspect().workspaceValue", async () => {
        await withHarness({ "typescript.suggest.paths": false }, async (harness, watcher) => {
            expect(await read(harness)).toEqual({ unifiedWorkspaceValue: null, unifiedValue: true, typescript: false });

            writeSettings(watcher, { "typescript.suggest.paths": false, "js/ts.suggest.paths": true });
            await vi.waitFor(async () => {
                expect(await read(harness)).toEqual({
                    unifiedWorkspaceValue: true,
                    unifiedValue: true,
                    typescript: false,
                });
            });
        });
    });

    it("[api:WorkspaceConfiguration.inspect] removing `js/ts.suggest.paths: true` clears inspect().workspaceValue", async () => {
        // Started with the key in the file; its value is the same as the default.
        const initial = { "typescript.suggest.paths": false, "js/ts.suggest.paths": true };
        await withHarness(initial, async (harness, watcher) => {
            expect((await read(harness)).unifiedWorkspaceValue).toBe(true);

            writeSettings(watcher, { "typescript.suggest.paths": false });
            await vi.waitFor(async () => {
                expect(await read(harness)).toEqual({
                    unifiedWorkspaceValue: null,
                    unifiedValue: true,
                    typescript: false,
                });
            });
        });
    });
});
