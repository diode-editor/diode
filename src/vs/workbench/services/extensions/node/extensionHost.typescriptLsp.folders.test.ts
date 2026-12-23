import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { documentVersion, provideDefinitions } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import type { IFoldersWindow } from "../../../../../TestUtils/foldersWindow.ts";
import { buildTypescriptLspExtension, openTypescriptFolders } from "../../../../../TestUtils/typescriptLspFixture.ts";

/** An implicit any is an error under `strict` alone, the wrong type always. */
const SOURCE = 'import { size } from "./lib.js";\nexport const f = (x) => size;\nexport const n: number = "s";\n';
const LIB = "export const size = 1;\n";
const FILES = {
    "a/tsconfig.json": JSON.stringify({ compilerOptions: { strict: false, module: "nodenext" } }),
    "a/main.ts": SOURCE,
    "a/lib.ts": LIB,
    "b/tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, module: "nodenext" } }),
    "b/main.ts": SOURCE,
    "b/lib.ts": LIB,
};
const POLL = { timeout: 15_000 };

describe("ExtensionHost — built-in TypeScript over several workspace folders", { timeout: 60_000 }, () => {
    let window: IFoldersWindow;

    beforeAll(buildTypescriptLspExtension, 180_000);

    afterEach(async () => {
        await window.dispose();
    });

    const errors = (name: string): unknown[] =>
        window
            .markers(name)
            .filter((marker) => marker.severity === 0)
            .map((marker) => marker.code)
            .toSorted();

    it("each folder keeps the options of its own tsconfig.json", async () => {
        window = await openTypescriptFolders(FILES, ["a", "b"]);
        window.open("a/main.ts");
        window.open("b/main.ts");
        await expect.poll(() => errors("b/main.ts"), POLL).toEqual(["2322", "7006"]);
        await expect.poll(() => errors("a/main.ts"), POLL).toEqual(["2322"]);
    });

    it("a folder added on the fly gets diagnostics and definitions; removed, it loses them; added again, has them back", async () => {
        window = await openTypescriptFolders(FILES, ["a"]);
        window.open("a/main.ts");
        await expect.poll(() => errors("a/main.ts"), POLL).toEqual(["2322"]);

        await window.setFolders(["a", "b"]);
        window.open("b/main.ts");
        await expect.poll(() => errors("b/main.ts"), POLL).toEqual(["2322", "7006"]);
        const uri = window.uri("b/main.ts");
        const versionId = documentVersion(window.harness, uri);
        const at = { uri, languageId: "typescript", versionId, line: 1, character: 25 };
        expect(await provideDefinitions(window.harness, at)).toMatchObject([{ uri: window.uri("b/lib.ts") }]);

        await window.setFolders(["a"]);
        await expect.poll(() => window.markers("b/main.ts"), { timeout: 5000 }).toEqual([]);
        expect(errors("a/main.ts")).toEqual(["2322"]);

        await window.setFolders(["a", "b"]);
        await expect.poll(() => errors("b/main.ts"), POLL).toEqual(["2322", "7006"]);
    });

    it("the first folder removed (the host starts again): its open file gets no diagnostics, the other folder's does", async () => {
        window = await openTypescriptFolders(FILES, ["a", "b"]);
        window.open("a/main.ts");
        window.open("b/main.ts");
        await expect.poll(() => errors("a/main.ts"), POLL).toEqual(["2322"]);

        await window.setFolders(["b"]);
        await window.harness.host.activateByEvent("onLanguage:typescript");
        window.open("b/lib.ts");
        await expect.poll(() => window.markers("a/main.ts"), POLL).toEqual([]);
        await expect.poll(() => errors("b/main.ts"), POLL).toEqual(["2322", "7006"]);
        expect(window.markers("a/main.ts")).toEqual([]);
    });
});
