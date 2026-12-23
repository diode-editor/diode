import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";

describe("ExtensionHost — workspace folders of a stock vscode-languageclient", { timeout: 30_000 }, () => {
    let harness: IExtensionHarness;

    beforeEach(async () => {
        harness = await createExtensionTestHarness({
            extensions: [extensionFixture("test.foldersClient", "workspaceFoldersClient.cjs")],
            activateEvents: [],
        });
    });

    afterEach(async () => {
        await harness.dispose();
    });

    const setFolders = (...names: string[]): Promise<void> =>
        harness.setWorkspaceFile(
            path.join(harness.tmpDir, "w.code-workspace"),
            names.map((name) => ({ path: path.join(harness.tmpDir, name), name })),
        );

    it("[api:workspace.onDidChangeWorkspaceFolders] the server gets workspace/didChangeWorkspaceFolders", async () => {
        await setFolders("a", "b");
        await harness.host.activateByEvent("*");
        const told = () => harness.commandRegistry.execute("test.server.folders");
        await expect.poll(told, { timeout: 10_000 }).toEqual([{ initial: ["a", "b"] }]);

        await setFolders("a", "b", "c");
        await setFolders("a", "c");
        await expect
            .poll(told, { timeout: 10_000 })
            .toEqual([{ initial: ["a", "b"] }, { added: ["c"], removed: [] }, { added: [], removed: ["b"] }]);
    });
});
