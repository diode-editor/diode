import * as fs from "node:fs";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeFileWatcher, makeLogger, testRegistry } from "../../../../TestUtils/configurationLayersFixture.ts";
import { ensureNoDisposablesAreLeakedInTestSuite } from "../../../../TestUtils/disposableLeaks.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../TestUtils/TempWorkspace.ts";
import type { IDisposable } from "../../../base/common/lifecycle.ts";
import { Uri } from "../../../base/common/uri.ts";
import { resolveUserDataPaths } from "../../environment/node/userDataPaths.ts";
import type { IFileWatcher } from "../../files/common/iFileWatcher.ts";
import { ChokidarFileWatcher } from "../../files/node/chokidarFileWatcher.ts";
import { DiskFileSystemProvider } from "../../files/node/diskFileSystemProvider.ts";
import type { ILogger } from "../../log/common/iLogger.ts";
import { ConfigurationModel } from "../common/configurationModel.ts";
import type { IConfigurationChangeEvent } from "../common/iConfigurationService.ts";

import { ConfigurationService, loadConfiguration } from "./configurationService.ts";

const disposables = ensureNoDisposablesAreLeakedInTestSuite();

describe("ConfigurationService — workspace layer", () => {
    let userData: ITempWorkspace;
    let folder: ITempWorkspace;

    beforeEach(() => {
        userData = createTempWorkspace({ prefix: "diode-cfg-user-" });
        folder = createTempWorkspace({ prefix: "diode-cfg-ws-" });
    });

    afterEach(() => {
        userData.dispose();
        folder.dispose();
    });

    function paths(profile?: string) {
        return resolveUserDataPaths({ homedir: "/never", userDataDir: userData.dir, profile });
    }

    function writeUser(content: string, profile?: string): void {
        const file = paths(profile).settingsFile;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content);
    }

    async function load(
        options: { folder?: string; logger?: ILogger; watcher?: IFileWatcher; profile?: string } = {},
    ): Promise<ConfigurationService> {
        const cfg = await loadConfiguration(
            paths(options.profile),
            options.logger,
            options.watcher,
            testRegistry(),
            options.folder === undefined ? undefined : { folders: [options.folder] },
        );
        return disposables.add(cfg);
    }

    function events(cfg: ConfigurationService): IConfigurationChangeEvent[] {
        const seen: IConfigurationChangeEvent[] = [];
        disposables.add(cfg.onDidChangeConfiguration((e) => seen.push(e)));
        return seen;
    }

    describe("read", () => {
        it("folder's .diode/settings.json is on top of user and profile; inspect and host data see the layer", async () => {
            writeUser(`{ "editor.tabSize": 2 }`);
            writeUser(`{ "workbench.colorTheme": "Light", "editor.tabSize": 3 }`, "compact");
            folder.writeFile(".diode/settings.json", `{ "editor.tabSize": 8, "workbench.colorTheme": "Solar" }`);

            const cfg = await load({ folder: folder.dir, profile: "compact" });

            expect(cfg.get("editor.tabSize")).toBe(8);
            expect(cfg.get("workbench.colorTheme")).toBe("Solar");
            expect(cfg.inspect("editor.tabSize")).toEqual({
                default: 4,
                // Named profile: only application keys come from User/settings.json.
                user: undefined,
                profile: 3,
                workspace: 8,
                value: 8,
            });
            expect(cfg.getConfigurationData().workspace).toEqual({
                editor: { tabSize: 8 },
                workbench: { colorTheme: "Solar" },
            });
        });

        it(".vscode/settings.json is NOT read — Diode has its own directory", async () => {
            folder.writeFile(".vscode/settings.json", `{ "editor.tabSize": 8 }`);

            const cfg = await load({ folder: folder.dir });

            expect(cfg.get("editor.tabSize")).toBe(4);
            expect(cfg.getConfigurationData().workspace).toEqual({});
        });

        it("no folder and no file — empty layer", async () => {
            const noFolder = await load();
            expect(noFolder.inspect("editor.tabSize").workspace).toBeUndefined();
            expect(noFolder.getConfigurationData().workspace).toEqual({});

            const noFile = await load({ folder: folder.dir });
            expect(noFile.getConfigurationData().workspace).toEqual({});
        });

        it("language section from the workspace applies to the language", async () => {
            folder.writeFile(".diode/settings.json", `{ "[go]": { "editor.tabSize": 8 } }`);

            const cfg = await load({ folder: folder.dir });

            expect(cfg.get("editor.tabSize")).toBe(4);
            expect(cfg.get("editor.tabSize", { overrideIdentifier: "go" })).toBe(8);
        });

        it("application/machine keys from the workspace do not apply, in a language section too; the log names them", async () => {
            writeUser(`{ "terminal.tier": "legacy" }`);
            folder.writeFile(
                ".diode/settings.json",
                JSON.stringify({
                    "terminal.tier": "kitty",
                    "update.mode": "none",
                    "java.secret": "/x",
                    "java.home": "/jdk",
                    "unknown.key": 1,
                    "files.exclude": { out: true },
                    "[go]": { "terminal.tier": "kitty", "editor.tabSize": 8 },
                }),
            );
            const logger = makeLogger();

            const cfg = await load({ folder: folder.dir, logger });

            expect(cfg.get("terminal.tier")).toBe("legacy");
            expect(cfg.get("update.mode")).toBe("default");
            // The manifest has no type and no default: its default is null, as upstream, not the workspace's value.
            expect(cfg.get("java.secret")).toBeNull();
            expect(cfg.inspect("terminal.tier").workspace).toBeUndefined();
            expect(cfg.get("java.home")).toBe("/jdk");
            expect(cfg.get("unknown.key")).toBe(1);
            expect(cfg.get("files.exclude")).toEqual({ out: true });
            // Only the machine key is dropped in the language section.
            expect(cfg.get("terminal.tier", { overrideIdentifier: "go" })).toBe("legacy");
            expect(cfg.get("editor.tabSize", { overrideIdentifier: "go" })).toBe(8);
            expect(cfg.getConfigurationData().workspace).toEqual({
                java: { home: "/jdk" },
                unknown: { key: 1 },
                files: { exclude: { out: true } },
                "[go]": { editor: { tabSize: 8 } },
            });
            expect(logger.warn).toHaveBeenCalledTimes(1);
            const message = logger.warn.mock.calls[0][0];
            expect(message).toContain(path.join(folder.dir, ".diode", "settings.json"));
            expect(message).toContain("ignored settings that can be set only in User settings");
            // Comma-separated list in registry order, the language section right after the key.
            expect(message.endsWith(": terminal.tier, [go].terminal.tier, update.mode, java.secret")).toBe(true);
        });

        it("dropped keys without a logger — no crash", async () => {
            folder.writeFile(".diode/settings.json", `{ "terminal.tier": "kitty" }`);

            const cfg = await load({ folder: folder.dir });

            expect(cfg.get("terminal.tier")).toBe("auto");
        });

        it("a clean workspace file logs nothing", async () => {
            folder.writeFile(".diode/settings.json", `{ "editor.tabSize": 8 }`);
            const logger = makeLogger();

            await load({ folder: folder.dir, logger });

            expect(logger.warn).not.toHaveBeenCalled();
        });

        it("broken workspace JSONC — error in the log and partial parse, as for the user file", async () => {
            folder.writeFile(".diode/settings.json", `{ "editor.tabSize": 8, oops }`);
            const logger = makeLogger();

            const cfg = await load({ folder: folder.dir, logger });

            expect(logger.error).toHaveBeenCalled();
            expect(cfg.get("editor.tabSize")).toBe(8);
        });
    });

    describe("folder change", () => {
        it("Open Folder: the layer is reread, the event carries changed keys; the same folder is a no-op", async () => {
            const other = createTempWorkspace({ prefix: "diode-cfg-ws2-" });
            try {
                folder.writeFile(".diode/settings.json", `{ "editor.tabSize": 8 }`);
                other.writeFile(".diode/settings.json", `{ "workbench.colorTheme": "Solar" }`);
                const watcher = new FakeFileWatcher();
                const cfg = await load({ folder: folder.dir, watcher });
                const seen = events(cfg);
                const file = path.join(folder.dir, ".diode", "settings.json");

                // The same path spelled differently is the same folder: no event and no
                // watch re-registration (re-registering on the same path would remove it).
                await cfg.setWorkspace([path.join(folder.dir, ".")]);
                expect(seen).toHaveLength(0);
                expect(watcher.watched()).toContain(file);

                await cfg.setWorkspace([other.dir]);
                expect(cfg.get("editor.tabSize")).toBe(4);
                expect(cfg.get("workbench.colorTheme")).toBe("Solar");
                expect(seen).toHaveLength(1);
                expect([...seen[0].affectedKeys].sort()).toEqual(["editor.tabSize", "workbench.colorTheme"]);

                await cfg.setWorkspace([]);
                expect(cfg.get("workbench.colorTheme")).toBe("Dark");
                expect(cfg.getConfigurationData().workspace).toEqual({});
                expect(seen).toHaveLength(2);
            } finally {
                other.dispose();
            }
        });

        it("closing the folder while its layer loads: close wins", async () => {
            folder.writeFile(".diode/settings.json", `{ "editor.tabSize": 8 }`);
            const cfg = await load();

            // Opening waits for the disk, closing does not: it finishes first.
            const opening = cfg.setWorkspace([folder.dir]);
            await cfg.setWorkspace([]);
            await opening;

            expect(cfg.get("editor.tabSize")).toBe(4);
            expect(cfg.getConfigurationData().workspace).toEqual({});
        });

        it("without a folder the layer is never read: neither on close nor on reload — no errors in the log", async () => {
            const logger = makeLogger();
            const cfg = await load({ folder: folder.dir, logger });

            await cfg.setWorkspace([]);
            await cfg.reload();

            expect(logger.error).not.toHaveBeenCalled();
        });

        it("from an empty window: a folder without .diode/settings.json fires no events", async () => {
            const cfg = await load();
            const seen = events(cfg);

            await cfg.setWorkspace([folder.dir]);

            expect(seen).toHaveLength(0);
            expect(cfg.getConfigurationData().workspace).toEqual({});
        });

        it("folder change during load: the last one wins", async () => {
            const other = createTempWorkspace({ prefix: "diode-cfg-ws2-" });
            try {
                folder.writeFile(".diode/settings.json", `{ "editor.tabSize": 8 }`);
                other.writeFile(".diode/settings.json", `{ "editor.tabSize": 2 }`);
                const cfg = await load();

                // Not awaiting the first: the second starts while the first is reading the file.
                const first = cfg.setWorkspace([folder.dir]);
                const second = cfg.setWorkspace([other.dir]);
                await Promise.all([first, second]);

                expect(cfg.get("editor.tabSize")).toBe(2);
                expect(cfg.inspect("editor.tabSize").workspace).toBe(2);
            } finally {
                other.dispose();
            }
        });
    });

    describe("live-reload", () => {
        it("watches the workspace file; an edit on disk gives a new value and an event", async () => {
            const watcher = new FakeFileWatcher();
            const file = folder.writeFile(".diode/settings.json", `{ "editor.tabSize": 8 }`);
            const cfg = await load({ folder: folder.dir, watcher });
            const seen = events(cfg);
            expect(watcher.watched()).toContain(file);

            fs.writeFileSync(file, `{ "editor.tabSize": 3 }`);
            watcher.fire(file);
            await vi.waitFor(() => {
                expect(cfg.get("editor.tabSize")).toBe(3);
            });
            expect(seen).toHaveLength(1);
            expect(seen[0].affectedKeys).toEqual(["editor.tabSize"]);
        });

        it("file appears later (the watch waits for it since the folder opened)", async () => {
            const watcher = new FakeFileWatcher();
            const cfg = await load({ folder: folder.dir, watcher });
            const file = path.join(folder.dir, ".diode", "settings.json");
            expect(watcher.watched()).toContain(file);

            folder.writeFile(".diode/settings.json", `{ "editor.tabSize": 8 }`);
            watcher.fire(file);
            await vi.waitFor(() => {
                expect(cfg.get("editor.tabSize")).toBe(8);
            });
        });

        it("folder change moves the watch; no folder — no watch", async () => {
            const watcher = new FakeFileWatcher();
            const cfg = await load({ watcher });
            const userFiles = [paths().settingsFile, path.join(path.dirname(paths().settingsFile), "tasks.json")];
            expect(watcher.watched()).toEqual(userFiles);

            await cfg.setWorkspace([folder.dir]);
            expect(watcher.watched()).toEqual([
                ...userFiles,
                path.join(folder.dir, ".diode", "settings.json"),
                path.join(folder.dir, ".diode", "tasks.json"),
                path.join(folder.dir, ".diode", "launch.json"),
            ]);

            await cfg.setWorkspace([]);
            expect(watcher.watched()).toEqual(userFiles);
        });

        it("reload() rereads the workspace layer too", async () => {
            const file = folder.writeFile(".diode/settings.json", `{ "editor.tabSize": 8 }`);
            const cfg = await load({ folder: folder.dir });

            fs.writeFileSync(file, `{ "editor.tabSize": 5 }`);
            await cfg.reload();

            expect(cfg.get("editor.tabSize")).toBe(5);
        });

        it("a reread finishing after a folder change does not apply its layer", async () => {
            const watcher = new FakeFileWatcher();
            const file = folder.writeFile(".diode/settings.json", `{ "editor.tabSize": 8 }`);
            const cfg = await load({ folder: folder.dir, watcher });

            fs.writeFileSync(file, `{ "editor.tabSize": 5 }`);
            // The reread starts and waits for the disk; meanwhile the folder is closed.
            watcher.fire(file);
            await cfg.setWorkspace([]);
            await new Promise((resolve) => setTimeout(resolve, 50));

            expect(cfg.get("editor.tabSize")).toBe(4);
            expect(cfg.getConfigurationData().workspace).toEqual({});
        });

        it("a watch event of the old folder after a change does not bring its layer back", async () => {
            const watcher = new FakeFileWatcher();
            const file = folder.writeFile(".diode/settings.json", `{ "editor.tabSize": 8 }`);
            const cfg = await load({ folder: folder.dir, watcher });
            const handler = (): void => {
                watcher.fire(file);
            };

            await cfg.setWorkspace([]);
            // The old folder's watch is removed: nobody holds the callback.
            handler();
            await cfg.reload();
            expect(cfg.get("editor.tabSize")).toBe(4);
        });

        it("file open in the editor: every save from it applies (real watcher)", async () => {
            // Regression: the document model and the configuration service watched one
            // file with two chokidar instances, and after the first atomic
            // save (temporary sibling + rename) both went blind.
            const file = folder.writeFile(".diode/settings.json", `{ "editor.tabSize": 8 }`);
            const cfg = await load({ folder: folder.dir, watcher: new ChokidarFileWatcher() });
            let modelCalls = 0;
            const editorModelWatch = new ChokidarFileWatcher().watchFile(file, () => {
                modelCalls++;
            });
            try {
                // Before `ready` chokidar swallows events as the initial state:
                // keep writing in place until both watchers see the write.
                await vi.waitFor(
                    () => {
                        fs.writeFileSync(file, `{ "editor.tabSize": 7 }`);
                        expect([cfg.get("editor.tabSize"), modelCalls > 0]).toEqual([7, true]);
                    },
                    { timeout: 10000, interval: 200 },
                );
                for (const tabSize of [2, 3, 6]) {
                    await new DiskFileSystemProvider().writeFile(
                        Uri.file(file),
                        new TextEncoder().encode(`{ "editor.tabSize": ${String(tabSize)} }`),
                        { atomic: true },
                    );
                    await vi.waitFor(() => {
                        expect(cfg.get("editor.tabSize")).toBe(tabSize);
                    });
                }
            } finally {
                editorModelWatch.dispose();
            }
        }, 20000);
    });

    describe("write", () => {
        it("workspace target: creates .diode/settings.json, value and event right away; the user file is untouched", async () => {
            const cfg = await load({ folder: folder.dir });
            const seen = events(cfg);

            await cfg.updateValue("editor.tabSize", 8, "workspace");

            const file = path.join(folder.dir, ".diode", "settings.json");
            expect(JSON.parse(fs.readFileSync(file, "utf-8"))).toEqual({ "editor.tabSize": 8 });
            expect(fs.existsSync(paths().settingsFile)).toBe(false);
            expect(cfg.get("editor.tabSize")).toBe(8);
            expect(cfg.inspect("editor.tabSize").workspace).toBe(8);
            expect(seen).toHaveLength(1);
            expect(seen[0].affectedKeys).toEqual(["editor.tabSize"]);
        });

        it("a new file is written with 4-space indent, like user settings.json", async () => {
            const cfg = await load({ folder: folder.dir });

            await cfg.updateValue("editor.tabSize", 8, "workspace");

            expect(fs.readFileSync(path.join(folder.dir, ".diode", "settings.json"), "utf-8")).toBe(
                '{\n    "editor.tabSize": 8\n}',
            );
        });

        it("unreadable file (not ENOENT) — write rejected, contents not overwritten", async () => {
            const file = folder.writeFile(".diode/settings.json", `{ "workbench.colorTheme": "Solar" }`);
            const cfg = await load({ folder: folder.dir });
            // Write only: reading fails with EACCES, while writing would succeed.
            fs.chmodSync(file, 0o200);
            try {
                await expect(cfg.updateValue("editor.tabSize", 8, "workspace")).rejects.toThrow(/EACCES/);
            } finally {
                fs.chmodSync(file, 0o600);
            }
            expect(fs.readFileSync(file, "utf-8")).toBe(`{ "workbench.colorTheme": "Solar" }`);
        });

        it("workspace target keeps comments; undefined removes the key", async () => {
            const file = folder.writeFile(
                ".diode/settings.json",
                `{\n    // project theme\n    "workbench.colorTheme": "Solar",\n    "editor.tabSize": 8\n}\n`,
            );
            const cfg = await load({ folder: folder.dir });

            await cfg.updateValue("editor.tabSize", undefined, "workspace");

            const written = fs.readFileSync(file, "utf-8");
            expect(written).toContain("// project theme");
            expect(written).not.toContain("editor.tabSize");
            expect(cfg.get("editor.tabSize")).toBe(4);
            expect(cfg.get("workbench.colorTheme")).toBe("Solar");
        });

        it("default target is user; undefined removes the key there too", async () => {
            writeUser(`{ "editor.tabSize": 2, "workbench.colorTheme": "Light" }`);
            const cfg = await load({ folder: folder.dir });

            await cfg.updateValue("editor.tabSize", undefined);

            expect(JSON.parse(fs.readFileSync(paths().settingsFile, "utf-8"))).toEqual({
                "workbench.colorTheme": "Light",
            });
            expect(cfg.get("editor.tabSize")).toBe(4);
            expect(fs.existsSync(path.join(folder.dir, ".diode"))).toBe(false);
        });

        it("without a folder a workspace write is rejected with the upstream message", async () => {
            const cfg = await load();

            await expect(cfg.updateValue("editor.tabSize", 8, "workspace")).rejects.toThrow(
                "Unable to write to Workspace Settings because no workspace is opened. Please open a workspace first and try again.",
            );
        });

        it("an application/machine key to the workspace is rejected, no file is created", async () => {
            const cfg = await load({ folder: folder.dir });

            await expect(cfg.updateValue("update.mode", "none", "workspace")).rejects.toThrow(
                "Unable to write update.mode to Workspace Settings. This setting can be written only into User settings.",
            );
            await expect(cfg.updateValue("java.secret", "/x", "workspace")).rejects.toThrow(
                "Unable to write java.secret to Workspace Settings.",
            );
            expect(fs.existsSync(path.join(folder.dir, ".diode"))).toBe(false);

            await cfg.updateValue("java.home", "/jdk", "workspace");
            expect(cfg.get("java.home")).toBe("/jdk");
        });

        it("concurrent writes to one file do not lose each other", async () => {
            const cfg = await load({ folder: folder.dir });

            await Promise.all([
                cfg.updateValue("editor.tabSize", 8, "workspace"),
                cfg.updateValue("workbench.colorTheme", "Solar", "workspace"),
                cfg.updateValue("editor.tabSize", 2),
                cfg.updateValue("workbench.colorTheme", "Light"),
            ]);

            const workspaceFile = path.join(folder.dir, ".diode", "settings.json");
            expect(JSON.parse(fs.readFileSync(workspaceFile, "utf-8"))).toEqual({
                "editor.tabSize": 8,
                "workbench.colorTheme": "Solar",
            });
            expect(JSON.parse(fs.readFileSync(paths().settingsFile, "utf-8"))).toEqual({
                "editor.tabSize": 2,
                "workbench.colorTheme": "Light",
            });
        });

        it("one failed write does not break the queue", async () => {
            const cfg = await load({ folder: folder.dir });

            const rejected = cfg.updateValue("update.mode", "none", "workspace");
            const next = cfg.updateValue("editor.tabSize", 8, "workspace");

            await expect(rejected).rejects.toThrow();
            await expect(next).resolves.toBeUndefined();
            expect(cfg.get("editor.tabSize")).toBe(8);
        });

        it("service without registry and paths: writing to the open folder's workspace works", async () => {
            const cfg = disposables.add(
                new ConfigurationService({
                    defaultsLayer: ConfigurationModel.EMPTY,
                    userLayer: ConfigurationModel.EMPTY,
                    profileLayer: ConfigurationModel.EMPTY,
                }),
            );
            await cfg.setWorkspace([folder.dir]);

            await cfg.updateValue("any.key", 1, "workspace");

            expect(cfg.get("any.key")).toBe(1);
        });
    });
});
