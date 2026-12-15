import { describe, expect, it } from "vitest";

import { dropSchemasUnder } from "./schemaAssociations.ts";

const BUILTIN_ROOT = "file:///extensions/html-language-features/out";

describe("dropSchemasUnder", () => {
    it("a schema inside a missing extension root is dropped, the rest is kept in order", () => {
        const builtin = { fileMatch: ["/package.json"], uri: `${BUILTIN_ROOT}/schemas/package.schema.json` };
        const onDisk = { fileMatch: ["/.eslintrc"], uri: "file:///home/me/.diode/extensions/x/schema.json" };
        const remote = { fileMatch: ["/tsconfig.json"], uri: "https://json.schemastore.org/tsconfig" };

        expect(dropSchemasUnder([onDisk, builtin, remote], [BUILTIN_ROOT])).toEqual({
            kept: [onDisk, remote],
            dropped: [builtin],
        });
    });

    it("only a path under the root counts: a sibling with the same prefix stays", () => {
        const sibling = { fileMatch: ["/a.json"], uri: `${BUILTIN_ROOT}-other/schema.json` };

        expect(dropSchemasUnder([sibling], [BUILTIN_ROOT]).kept).toEqual([sibling]);
    });

    it("one missing root among several is enough", () => {
        const builtin = { fileMatch: ["/package.json"], uri: `${BUILTIN_ROOT}/schemas/package.schema.json` };

        expect(dropSchemasUnder([builtin], ["file:///extensions/other/out", BUILTIN_ROOT]).dropped).toEqual([builtin]);
    });
});
