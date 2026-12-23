import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { NULL_STATE_SERVICE } from "../../../../platform/state/common/nullStateService.ts";
import type { IWorkspaceFileFolder } from "../../../../platform/workspace/common/workspaceFile.ts";
import { WorkspaceFoldersExtensionAdapter } from "../../../api/browser/workspaceFoldersExtensionAdapter.ts";
import { StatusBarService } from "../../statusbar/common/statusBarService.ts";

/** A restart is a new subprocess, not one RPC round trip. */
const RESTART_TIMEOUT_MS = 15_000;

/**
 * The real adapter over an editing service reduced to a list: what the real one writes and where it enters is
 * `workbench.updateWorkspaceFolders.test.ts`.
 */
describe("ExtensionHost — workspace.updateWorkspaceFolders through a real subprocess", { timeout: 30_000 }, () => {
    let harness: IExtensionHarness;
    let folders: IWorkspaceFileFolder[];
    let failure: Error | undefined;
    let toasts: string[];
    const at = (name: string): string => path.join(harness.tmpDir, name);
    const run = (command: string, ...args: unknown[]): Promise<unknown> =>
        Promise.resolve(harness.commandRegistry.execute(command, ...args));

    beforeEach(async () => {
        failure = undefined;
        toasts = [];
        harness = await createExtensionTestHarness({
            extensions: [extensionFixture("test.updatesWorkspaceFolders", "updatesWorkspaceFolders.cjs")],
            workspaceFoldersSink: new WorkspaceFoldersExtensionAdapter(
                () => ({
                    updateFolders: async (index, deleteCount, toAdd) => {
                        if (failure !== undefined) throw failure;
                        // `skipped` stands for a path that names a file.
                        const added = toAdd.filter(({ name }) => name !== "skipped");
                        const next = folders.toSpliced(
                            index,
                            deleteCount,
                            ...added.map(({ uri, name }) => ({ path: uri.fsPath, name })),
                        );
                        if (added.length + deleteCount === 0) return;
                        folders = next;
                        await harness.setWorkspaceFile(at("w.code-workspace"), folders);
                    },
                }),
                new StatusBarService(NULL_STATE_SERVICE),
                {
                    show: ({ message }) => {
                        toasts.push(message);
                        return { dispose: () => undefined } as never;
                    },
                },
                () => "Folder Probe",
            ),
        });
        folders = [
            { path: at("a"), name: "a" },
            { path: at("b"), name: "b" },
        ];
        await harness.setWorkspaceFile(at("w.code-workspace"), folders);
    });

    afterEach(async () => {
        await harness.dispose();
    });

    it("[api:workspace.updateWorkspaceFolders] add: true and the new list at once, then the event in the same process", async () => {
        const [pid] = String(await run("test.seen")).split(" ");
        await expect(run("test.addFolder", at("c"), "Web")).resolves.toBe("true a,b,Web");
        await expect.poll(() => run("test.seen")).toBe(`${pid} 1 a,b,Web`);
        expect(toasts).toEqual([]);
    });

    it("[api:workspace.updateWorkspaceFolders] two calls in a row: the second is false; after the event true again", async () => {
        await expect(run("test.twice", at("c"), at("d"))).resolves.toEqual(["true a,c,b", "false a,c,b"]);
        await expect.poll(async () => String(await run("test.seen")).split(" ")[1]).toBe("1");
        await expect(run("test.updateFolders", 1, 1)).resolves.toBe("true a,b");
    });

    it("another first folder: a new process that sees it", async () => {
        const [pid] = String(await run("test.seen")).split(" ");
        await expect(run("test.updateFolders", 0, 1, [at("c")])).resolves.toBe("true c,b");
        await expect
            .poll(
                async () =>
                    String(await run("test.seen"))
                        .split(" ")
                        .slice(1),
                { timeout: RESTART_TIMEOUT_MS },
            )
            .toEqual(["0", "c,b"]);
        expect(String(await run("test.seen")).split(" ")[0]).not.toBe(pid);
    });

    it("[api:workspace.updateWorkspaceFolders] a failure: a toast, the old list is back, the next call works", async () => {
        failure = new Error("read-only");
        await expect(run("test.addFolder", at("c"))).resolves.toBe("true a,b,c");
        await expect
            .poll(async () =>
                String(await run("test.seen"))
                    .split(" ")
                    .slice(1),
            )
            .toEqual(["0", "a,b"]);
        expect(toasts).toEqual(["Extension 'Folder Probe' failed to update workspace folders: Error: read-only"]);
        failure = undefined;
        await expect(run("test.addFolder", at("c"))).resolves.toBe("true a,b,c");
    });

    it("a change that comes to nothing: no toast, the old list is back, the next call works", async () => {
        await expect(run("test.addFolder", at("c"), "skipped")).resolves.toBe("true a,b,skipped");
        await expect
            .poll(async () =>
                String(await run("test.seen"))
                    .split(" ")
                    .slice(1),
            )
            .toEqual(["0", "a,b"]);
        expect(toasts).toEqual([]);
        await expect(run("test.addFolder", at("c"))).resolves.toBe("true a,b,c");
    });
});
