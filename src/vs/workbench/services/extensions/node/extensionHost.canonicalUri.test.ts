import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { Uri } from "../../../../base/common/uri.ts";

const FIXTURE = extensionFixture("test.nonCanonicalPath", "opensNonCanonicalPath.cjs");

describe("ExtensionHost — openTextDocument of a non-canonical file path (subprocess)", () => {
    let harness: IExtensionHarness;

    beforeEach(async () => {
        harness = await createExtensionTestHarness({
            extensions: [FIXTURE],
            initialFile: { name: "a.ts", content: "const a = 1;\n" },
        });
    });

    afterEach(async () => {
        await harness.dispose();
    });

    it("[api:workspace.openTextDocument] a doubled slash is the same document, shown in its own tab (upstream asCanonicalUri)", async () => {
        const canonical = Uri.file(`${harness.tmpDir}/a.ts`).toString();

        const result = await harness.commandRegistry.execute("test.nonCanonicalPath.reopen", harness.tmpDir, "a.ts");

        expect(result).toEqual({ same: true, uri: canonical, shown: canonical });
        expect(harness.group.getEditors().map((editor) => editor.uri.toString())).toEqual([canonical]);
    });

    it("[api:window.showTextDocument] a uri with a doubled slash shows the open document, not a second tab", async () => {
        const canonical = Uri.file(`${harness.tmpDir}/a.ts`).toString();

        const shown = await harness.commandRegistry.execute("test.nonCanonicalPath.showUri", harness.tmpDir, "a.ts");

        expect(shown).toBe(canonical);
        expect(harness.group.getEditors().map((editor) => editor.uri.toString())).toEqual([canonical]);
    });

    it("[api:window.showTextDocument] a content provider's uri is not a disk path: its tab keeps the doubled slash", async () => {
        const opened = await harness.commandRegistry.execute("test.nonCanonicalPath.virtual");

        expect(opened).toBe("nc-virtual:/a//b.txt");
        expect(harness.group.getEditors().map((editor) => editor.uri.toString())).toContain("nc-virtual:/a//b.txt");
    });

    it("[api:commands.executeCommand] vscode.open of a uri with a doubled slash keeps the one tab", async () => {
        const canonical = Uri.file(`${harness.tmpDir}/a.ts`).toString();

        await harness.commandRegistry.execute("test.nonCanonicalPath.open", harness.tmpDir, "a.ts");

        expect(harness.group.getEditors().map((editor) => editor.uri.toString())).toEqual([canonical]);
    });
});
