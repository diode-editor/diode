import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { Uri } from "../../../../base/common/uri.ts";

const FIXTURE = extensionFixture("test.nonCanonicalEdges", "opensNonCanonicalPathEdges.cjs");

describe("ExtensionHost — non-canonical file uris built by an extension (subprocess)", () => {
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

    it.each(["doubled", "dot", "dotdot"])(
        "[api:workspace.openTextDocument] a %s path opened first is the document the canonical uri opens",
        async (kind) => {
            const canonical = Uri.file(`${harness.tmpDir}/a.ts`).toString();

            const result = await harness.commandRegistry.execute(
                "test.nonCanonicalEdges.openFirst",
                harness.tmpDir,
                "a.ts",
                kind,
            );

            expect(result).toEqual({ same: true, uri: canonical, shown: canonical, textDocuments: [canonical] });
            expect(harness.group.getEditors().map((editor) => editor.uri.toString())).toEqual([canonical]);
        },
    );

    it.each(["dot", "dotdot"])("[api:window.showTextDocument] a %s path shows the open document", async (kind) => {
        const canonical = Uri.file(`${harness.tmpDir}/a.ts`).toString();

        const shown = await harness.commandRegistry.execute(
            "test.nonCanonicalEdges.show",
            harness.tmpDir,
            "a.ts",
            kind,
        );

        expect(shown).toBe(canonical);
        expect(harness.group.getEditors().map((editor) => editor.uri.toString())).toEqual([canonical]);
    });
});
