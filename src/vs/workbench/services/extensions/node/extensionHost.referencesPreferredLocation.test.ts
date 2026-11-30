import * as fs from "node:fs";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createExtensionTestHarness, extensionFixture } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";

import type { IExtensionRegistration } from "./iExtensionEntry.ts";

const REFERENCES_VIEW_MANIFEST = path.resolve(
    import.meta.dirname,
    "../../../../../../extensions/references-view/package.json",
);

// The file references command of Astro (and of VS Code's TypeScript) sets `references.preferredLocation` to "view" in
// the workspace around `editor.action.showReferences` and puts the old value back. The key comes from the built-in
// references-view, as in VS Code; unregistered, the first `update` threw and the command did nothing.
describe("ExtensionHost — references.preferredLocation of the built-in references-view", () => {
    let folder: ITempWorkspace;

    beforeEach(() => {
        folder = createTempWorkspace({ prefix: "diode-ext-refs-ws-" });
    });

    afterEach(() => {
        folder.dispose();
    });

    it("an extension writes `view` to the workspace and takes it back to the default `peek`", async () => {
        const fixture = extensionFixture("test.updatesConfiguration", "updatesConfiguration.cjs");
        const harness = await createExtensionTestHarness({
            extensions: [
                fixture,
                // Only its manifest: the keys of a built-in are registered whether it is activated or not.
                {
                    id: "vscode.references-view",
                    manifest: JSON.parse(
                        fs.readFileSync(REFERENCES_VIEW_MANIFEST, "utf8"),
                    ) as IExtensionRegistration["manifest"],
                    mainPath: fixture.mainPath,
                    activationEvents: [],
                },
            ],
            workspaceFolders: [folder.dir],
        });
        try {
            const update = async (value: unknown): Promise<unknown> =>
                await harness.commandRegistry.execute(
                    "test.config.update",
                    "references",
                    "preferredLocation",
                    value,
                    null,
                );
            expect(await update("view")).toMatchObject({ value: "view", workspaceValue: "view" });
            expect(await update(null)).toMatchObject({ value: "peek", workspaceValue: null });
        } finally {
            await harness.dispose();
        }
    });
});
