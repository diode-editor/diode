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

/**
 * The nested folder comes back on disk while the outer one is watched all along: a branch switch, a clean checkout.
 * The outer folder sees its files, so a string pattern has to report them.
 */
describe("ExtensionHost — a nested workspace folder that appears on disk later", { timeout: TIMEOUT_MS }, () => {
    let harness: IExtensionHarness;
    const at = (...segments: string[]): string => path.join(harness.tmpDir, ...segments);
    const folder = (name: string) => ({ path: at(name), name: path.basename(name) });
    const seen = async (): Promise<unknown[]> =>
        ((await harness.commandRegistry.execute("test.seen")) as unknown[])
            .slice(1)
            .filter((event) => String(event).startsWith("any "));
    const open = async (...names: string[]): Promise<void> => {
        await harness.setWorkspaceFile(at("w.code-workspace"), names.map(folder));
        await settle(WATCHING_MS);
    };

    beforeEach(async () => {
        harness = await createExtensionTestHarness({
            extensions: [extensionFixture("test.multiRootPaths", "multiRootPaths.cjs")],
            fileWatcher: new FileWatcherAdapter(new ChokidarTreeWatcher(), () => []),
        });
        fs.mkdirSync(at("mono"), { recursive: true });
    });

    afterEach(async () => {
        await harness.dispose();
    });

    it("[api:workspace.createFileSystemWatcher] deleted and created again: its files are still heard", async () => {
        fs.mkdirSync(at("mono/app"));
        await open("mono", "mono/app");
        const before = harness.writeFile("mono/app/before.x", "");
        await expect.poll(seen, { timeout: 5000 }).toEqual([`any ${before}`]);

        fs.rmSync(at("mono/app"), { recursive: true });
        await settle(WATCHING_MS);
        fs.mkdirSync(at("mono/app"));
        await settle(WATCHING_MS);
        const after = harness.writeFile("mono/app/after.x", "");

        await expect.poll(seen, { timeout: 5000 }).toEqual([`any ${before}`, `any ${after}`]);
    });

    it("[api:workspace.createFileSystemWatcher] missing when the workspace opens: its files are heard once it is there", async () => {
        await open("mono", "mono/app");

        fs.mkdirSync(at("mono/app"));
        await settle(WATCHING_MS);
        const file = harness.writeFile("mono/app/a.x", "");

        await expect.poll(seen, { timeout: 5000 }).toEqual([`any ${file}`]);
    });
});
