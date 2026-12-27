import { describe, expect, it } from "vitest";

import { createBuiltinLanguages } from "../../../../../TestUtils/builtinLanguages.ts";
import { EMPTY_LANGUAGE_CONFIGURATION } from "../../../../editor/common/languages/languageConfiguration.ts";

describe("LanguageConfigurationService over builtin language packs", () => {
    it("loads the stock typescript configuration (JSONC with comments and trailing commas)", async () => {
        const { configurations: service } = await createBuiltinLanguages();

        const config = await service.ensureLoaded("typescript");
        expect(config.comments).toEqual({ lineComment: "//", blockComment: ["/*", "*/"] });
        expect(config.brackets).toContainEqual(["{", "}"]);
        expect(config.autoClosingPairs).toContainEqual({ open: "{", close: "}", notIn: [] });
        expect(config.surroundingPairs).toContainEqual(["'", "'"]);
    });

    it("css has only block comment tokens — the fallback language for commentLine", async () => {
        const { configurations: service } = await createBuiltinLanguages();

        const config = await service.ensureLoaded("css");
        expect(config.comments).toEqual({ lineComment: undefined, blockComment: ["/*", "*/"] });
    });

    it("typescript and typescriptreact share one configuration file and both resolve", async () => {
        const { configurations: service } = await createBuiltinLanguages();

        const ts = await service.ensureLoaded("typescript");
        const tsx = await service.ensureLoaded("typescriptreact");
        expect(tsx.comments).toEqual(ts.comments);
        expect(tsx.autoClosingPairs).toEqual(ts.autoClosingPairs);
    });

    it("plaintext has no configuration file and resolves to the empty configuration", async () => {
        const { configurations: service } = await createBuiltinLanguages();
        expect(await service.ensureLoaded("plaintext")).toBe(EMPTY_LANGUAGE_CONFIGURATION);
    });
});
