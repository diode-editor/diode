import * as fs from "node:fs";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { ChokidarTreeWatcher } from "../../../../platform/files/node/chokidarTreeWatcher.ts";
import { FileWatcherAdapter } from "../../../api/browser/fileWatcherAdapter.ts";

/** A subprocess restart plus chokidar's own start, under a full local load. */
const TIMEOUT_MS = 30_000;

/** Before `ready` chokidar takes what it finds for the initial state (extensionHost.fileWatcherSubprocess.test.ts). */
const WATCHING_MS = 400;

describe("ExtensionHost — workspace paths with several folders", { timeout: TIMEOUT_MS }, () => {
    let harness: IExtensionHarness;
    const at = (...segments: string[]): string => path.join(harness.tmpDir, ...segments);
    const run = (id: string, ...args: unknown[]): Promise<unknown> =>
        Promise.resolve(harness.commandRegistry.execute(id, ...args));
    const seen = async (): Promise<unknown[]> => ((await run("test.seen")) as unknown[]).slice(1);
    const folder = (name: string) => ({ path: at(name), name: path.basename(name) });
    const open = async (...names: string[]): Promise<void> => {
        await harness.setWorkspaceFile(at("w.code-workspace"), names.map(folder));
        await settle(WATCHING_MS);
    };
    const create = (file: string): string => harness.writeFile(file, "");

    beforeEach(async () => {
        harness = await createExtensionTestHarness({
            extensions: [extensionFixture("test.multiRootPaths", "multiRootPaths.cjs")],
            fileWatcher: new FileWatcherAdapter(new ChokidarTreeWatcher(), () => []),
        });
        for (const name of ["mono/app", "api", "late"]) fs.mkdirSync(at(name), { recursive: true });
        await open("mono", "mono/app", "api");
    });

    afterEach(async () => {
        await harness.dispose();
    });

    it("[api:workspace.getWorkspaceFolder] [api:workspace.asRelativePath] [api:workspace.findFiles] the deepest folder, its name first, every file once", async () => {
        const files = [create("api/s.x"), create("mono/app/a.x"), create("mono/m.x")];

        await expect(run("test.paths", files[1])).resolves.toEqual(["app", "app/a.x", "a.x"]);
        await expect(run("test.paths", at("mono", "app"))).resolves.toEqual(["app", "mono/app", "app"]);
        await expect(run("test.paths", at("api"))).resolves.toEqual(["api", at("api"), at("api")]);
        await expect(run("test.find", "**/*.x")).resolves.toEqual(files);
        await expect(run("test.find", "**/*.x", 1)).resolves.toEqual([files[1]]);
    });

    it("[api:workspace.createFileSystemWatcher] [api:RelativePattern] a string pattern hears every folder, a file of nested ones once; a RelativePattern only its folder", async () => {
        const [api, app, mono] = [create("api/s.x"), create("mono/app/a.x"), create("mono/m.x")];

        await expect.poll(seen, { timeout: 5000 }).toHaveLength(4);
        // Room for a repeat to arrive.
        await settle(200);
        expect((await seen()).toSorted()).toEqual([`any ${api}`, `any ${app}`, `any ${mono}`, `second ${app}`].sort());
    });

    it("[api:workspace.createFileSystemWatcher] a folder added later is heard by the same watcher, a removed one no more", async () => {
        const [pid] = (await run("test.seen")) as unknown[];
        await open("mono", "mono/app", "late");

        create("api/s.x");
        const late = create("late/l.x");

        await expect.poll(seen, { timeout: 5000 }).toEqual([`any ${late}`]);
        await settle(200);
        await expect(run("test.seen")).resolves.toEqual([pid, `any ${late}`]);
    });
});
