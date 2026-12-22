import * as fs from "node:fs";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { FakeFileWatcher, testRegistry } from "../../../../TestUtils/configurationLayersFixture.ts";
import { ensureNoDisposablesAreLeakedInTestSuite } from "../../../../TestUtils/disposableLeaks.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../../base/common/uri.ts";
import { resolveUserDataPaths } from "../../environment/node/userDataPaths.ts";
import type { IFileWatcher } from "../../files/common/iFileWatcher.ts";
import type { IConfigurationChangeEvent } from "../common/iConfigurationService.ts";

import { type ConfigurationService, loadConfiguration } from "./configurationService.ts";

const disposables = ensureNoDisposablesAreLeakedInTestSuite();

const NO_RESOURCE = "Unable to write to Folder Settings because no resource is provided.";

describe("ConfigurationService — the settings of each folder of a .code-workspace window", () => {
    let userData: ITempWorkspace;
    let repo: ITempWorkspace;

    beforeEach(() => {
        userData = createTempWorkspace({ prefix: "diode-cfg-user-" });
        repo = createTempWorkspace({ prefix: "diode-cfg-repo-" });
        write("web.code-workspace", { settings: { "editor.tabSize": 3, "[go]": { "editor.tabSize": 7 } } });
        write("a/.diode/settings.json", { "editor.tabSize": 2, "files.exclude": { dist: true } });
        write("b/.diode/settings.json", { "editor.tabSize": 4 });
    });

    afterEach(() => {
        userData.dispose();
        repo.dispose();
    });

    function write(file: string, content: unknown): void {
        repo.writeFile(file, JSON.stringify(content));
    }

    function read(file: string): unknown {
        return JSON.parse(fs.readFileSync(repo.path(file), "utf-8"));
    }

    function at(file: string): { resource: Uri } {
        return { resource: Uri.file(repo.path(file)) };
    }

    async function load(folders = ["a", "b"], watcher?: IFileWatcher): Promise<ConfigurationService> {
        return disposables.add(
            await loadConfiguration(
                resolveUserDataPaths({ homedir: "/never", userDataDir: userData.dir }),
                undefined,
                watcher,
                testRegistry(),
                { folders: folders.map((folder) => repo.path(folder)), configuration: repo.path("web.code-workspace") },
            ),
        );
    }

    function events(cfg: ConfigurationService): IConfigurationChangeEvent[] {
        const seen: IConfigurationChangeEvent[] = [];
        disposables.add(cfg.onDidChangeConfiguration((e) => seen.push(e)));
        return seen;
    }

    describe("read", () => {
        it("a resource takes the layer of its folder", async () => {
            const cfg = await load();

            expect(cfg.get("editor.tabSize", at("a/src/x.ts"))).toBe(2);
            expect(cfg.get("editor.tabSize", at("b/x.ts"))).toBe(4);
            expect(cfg.get("files.exclude", at("a"))).toEqual({ dist: true });
            expect(cfg.get("files.exclude", at("b"))).toEqual({});
            expect(cfg.inspect("editor.tabSize", at("b/x.ts"))).toMatchObject({
                workspace: 3,
                workspaceFolder: 4,
                value: 4,
            });
        });

        it("no resource or one outside every folder — the workspace's value, even with a single folder", async () => {
            const cfg = await load(["a"]);

            for (const overrides of [undefined, {}, at("b/x.ts"), { resource: Uri.parse("untitled:a") }]) {
                expect(cfg.get("editor.tabSize", overrides)).toBe(3);
                expect(cfg.inspect("editor.tabSize", overrides)).toMatchObject({
                    workspaceFolder: undefined,
                    value: 3,
                });
            }
        });

        it("nested folders: the deepest one, without the layer of the outer", async () => {
            write("a/lib/.diode/settings.json", { "files.exclude": { out: true } });
            const cfg = await load(["a", "a/lib"]);

            expect(cfg.get("files.exclude", at("a/lib/x.ts"))).toEqual({ out: true });
            expect(cfg.get("editor.tabSize", at("a/lib/x.ts"))).toBe(3);
        });

        it("a language section of the folder beats the workspace's, which beats the folder's plain value", async () => {
            write("b/.diode/settings.json", { "[go]": { "editor.tabSize": 8 } });
            const cfg = await load();

            expect(cfg.get("editor.tabSize", { ...at("b/x.go"), overrideIdentifier: "go" })).toBe(8);
            expect(cfg.get("editor.tabSize", { ...at("a/x.go"), overrideIdentifier: "go" })).toBe(7);
            expect(cfg.get("editor.tabSize", { ...at("b/x.ts"), overrideIdentifier: "typescript" })).toBe(3);
        });

        it("tasks.json and launch.json are sections of their folder's layer", async () => {
            write("a/.diode/tasks.json", { version: "a" });
            write("b/.diode/tasks.json", { version: "b" });
            write("b/.diode/launch.json", { version: "launch-b" });
            const cfg = await load();

            expect(cfg.inspect("tasks.version", at("a")).workspaceFolder).toBe("a");
            expect(cfg.inspect("tasks.version", at("b")).workspaceFolder).toBe("b");
            expect(cfg.inspect("launch.version", at("b")).workspaceFolder).toBe("launch-b");
            expect(cfg.inspect("launch.version", at("a")).workspaceFolder).toBeUndefined();
            expect(cfg.get("tasks.version")).toBeUndefined();
        });

        it("the data for extensions has the layer of every folder, in the workspace's order", async () => {
            write("b/.diode/settings.json", { "editor.tabSize": 4, "workbench.colorTheme": "not a folder's key" });
            expect((await load(["b", "c", "a"])).getConfigurationData().folders).toEqual([
                { uri: at("b").resource.toString(), contents: { editor: { tabSize: 4 } } },
                { uri: at("c").resource.toString(), contents: {} },
                {
                    uri: at("a").resource.toString(),
                    contents: { editor: { tabSize: 2 }, files: { exclude: { dist: true } } },
                },
            ]);
        });
    });

    describe("live update", () => {
        it("an edit of one folder's file changes only that folder; the event tells the resources apart", async () => {
            const watcher = new FakeFileWatcher();
            const cfg = await load(["a", "b"], watcher);
            const seen = events(cfg);

            write("b/.diode/settings.json", { "editor.tabSize": 6 });
            watcher.fire(repo.path("b/.diode/settings.json"));
            await expect.poll(() => cfg.get("editor.tabSize", at("b/x.ts"))).toBe(6);

            expect(cfg.get("editor.tabSize", at("a/x.ts"))).toBe(2);
            expect(seen.map((e) => e.affectedKeys)).toEqual([["editor.tabSize"]]);
            const [event] = seen;
            expect(event.affectsConfiguration("editor.tabSize")).toBe(true);
            expect(event.affectsConfiguration("editor", at("b/x.ts"))).toBe(true);
            expect(event.affectsConfiguration("editor", at("a/x.ts"))).toBe(false);
            expect(event.affectsConfiguration("files", at("b/x.ts"))).toBe(false);
            // The workspace's `[go]` section hides the folder's plain value.
            expect(event.affectsConfiguration("editor.tabSize", { ...at("b/x.go"), overrideIdentifier: "go" })).toBe(
                false,
            );
        });

        it("an added folder is read and watched, a removed one no longer is", async () => {
            const watcher = new FakeFileWatcher();
            const cfg = await load(["a"], watcher);
            const seen = events(cfg);

            await cfg.setWorkspace([repo.path("a"), repo.path("b")], repo.path("web.code-workspace"));
            expect(cfg.get("editor.tabSize", at("b/x.ts"))).toBe(4);
            expect(watcher.watched()).toEqual(
                expect.arrayContaining(
                    ["settings", "tasks", "launch"].flatMap((name) => [
                        repo.path(`a/.diode/${name}.json`),
                        repo.path(`b/.diode/${name}.json`),
                    ]),
                ),
            );

            await cfg.setWorkspace([repo.path("b")], repo.path("web.code-workspace"));
            expect(cfg.get("editor.tabSize", at("a/x.ts"))).toBe(3);
            expect(watcher.watched().filter((file) => file.startsWith(repo.path("a")))).toEqual([]);
            expect(watcher.watched()).toContain(repo.path("b/.diode/settings.json"));
            // The keys of the added and of the removed folder.
            expect(seen.map((e) => [...e.affectedKeys].sort())).toEqual([
                ["editor.tabSize"],
                ["editor.tabSize", "files.exclude.dist"],
            ]);
        });

        it("the folders change while the previous set is loading: the last set wins", async () => {
            const cfg = await load(["a"]);
            const file = repo.path("web.code-workspace");

            await Promise.all([
                cfg.setWorkspace([repo.path("a"), repo.path("b")], file),
                cfg.setWorkspace([repo.path("b")], file),
            ]);

            expect(cfg.get("editor.tabSize", at("b/x.ts"))).toBe(4);
            expect(cfg.get("editor.tabSize", at("a/x.ts"))).toBe(3);
        });

        it("a user setting saved while a new set is loading leaves the applied layers alone", async () => {
            const cfg = await load(["a"]);
            const seen = events(cfg);

            const change = cfg.setWorkspace([repo.path("b")], repo.path("web.code-workspace"));
            const saved = cfg.updateValue("workbench.colorTheme", "Solar");
            await Promise.all([change, saved]);

            // Each change is reported once, whichever finishes first.
            expect(seen.flatMap((e) => e.affectedKeys).sort()).toEqual([
                "editor.tabSize",
                "files.exclude.dist",
                "workbench.colorTheme",
            ]);
        });
    });

    describe("write", () => {
        it("the folder target goes to the file of the resource's folder and keeps its tasks", async () => {
            write("b/.diode/tasks.json", { version: "2.0.0" });
            const cfg = await load();

            await cfg.updateValue("editor.tabSize", 8, "workspaceFolder", at("b/src/x.ts").resource);

            expect(read("b/.diode/settings.json")).toEqual({ "editor.tabSize": 8 });
            expect(read("a/.diode/settings.json")).toMatchObject({ "editor.tabSize": 2 });
            expect(cfg.get("editor.tabSize", at("b/x.ts"))).toBe(8);
            expect(cfg.get("editor.tabSize", at("a/x.ts"))).toBe(2);
            expect(cfg.get("tasks.version", at("b"))).toBe("2.0.0");
        });

        it("tasks and launch go to the files of the resource's folder", async () => {
            const cfg = await load();

            await cfg.updateValue("tasks.version", "2.0.0", "workspaceFolder", at("b").resource);
            await cfg.updateValue("launch.version", "0.2.0", "workspaceFolder", at("b").resource);

            expect(read("b/.diode/tasks.json")).toMatchObject({ version: "2.0.0" });
            expect(read("b/.diode/launch.json")).toEqual({ version: "0.2.0" });
            expect(fs.readdirSync(repo.path("a/.diode"))).toEqual(["settings.json"]);
        });

        it("without a resource or outside every folder the folder target is refused", async () => {
            const cfg = await load();

            for (const key of ["editor.tabSize", "tasks.version", "launch.version"]) {
                for (const resource of [undefined, at("c/x.ts").resource]) {
                    await expect(cfg.updateValue(key, 1, "workspaceFolder", resource)).rejects.toThrow(NO_RESOURCE);
                }
            }
        });

        it("a folder window takes a resource of its folder and refuses one outside it", async () => {
            const cfg = await load();
            await cfg.setWorkspace([repo.path("a")]);

            await cfg.updateValue("files.exclude", {}, "workspaceFolder", at("a/x.ts").resource);
            expect(read("a/.diode/settings.json")).toEqual({ "editor.tabSize": 2, "files.exclude": {} });

            await expect(
                cfg.updateValue("editor.tabSize", 6, "workspaceFolder", at("b/x.ts").resource),
            ).rejects.toThrow(NO_RESOURCE);
        });
    });
});
