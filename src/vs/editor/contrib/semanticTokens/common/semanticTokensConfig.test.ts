import { describe, expect, it } from "vitest";

import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { Uri } from "../../../../base/common/uri.ts";
import {
    type ISemanticTokenStyleResolver,
    NULL_SEMANTIC_TOKEN_STYLE_RESOLVER,
} from "../../../common/languages/iSemanticTokenStyleResolver.ts";

import { isSemanticColoringEnabled, SEMANTIC_HIGHLIGHTING_SETTING_ID } from "./semanticTokensConfig.ts";

const JAVA = { uri: Uri.file("/repo/A.java"), languageId: "java" };
const TYPESCRIPT = { uri: Uri.file("/repo/a.ts"), languageId: "typescript" };
const THEME_ON: ISemanticTokenStyleResolver = { ...NULL_SEMANTIC_TOKEN_STYLE_RESOLVER, semanticHighlighting: true };
const THEME_OFF = NULL_SEMANTIC_TOKEN_STYLE_RESOLVER;

describe("isSemanticColoringEnabled", () => {
    it("key is editor.semanticHighlighting.enabled", () => {
        expect(SEMANTIC_HIGHLIGHTING_SETTING_ID).toBe("editor.semanticHighlighting.enabled");
    });

    it("default configuredByTheme defers to the theme flag", () => {
        const configuration = createTestConfigurationService();
        expect(configuration.get(SEMANTIC_HIGHLIGHTING_SETTING_ID)).toBe("configuredByTheme");
        expect(isSemanticColoringEnabled(JAVA, configuration, THEME_ON)).toBe(true);
        expect(isSemanticColoringEnabled(JAVA, configuration, THEME_OFF)).toBe(false);
    });

    it("boolean setting value decides on its own, regardless of theme", () => {
        expect(
            isSemanticColoringEnabled(
                JAVA,
                createTestConfigurationService({ [SEMANTIC_HIGHLIGHTING_SETTING_ID]: false }),
                THEME_ON,
            ),
        ).toBe(false);
        expect(
            isSemanticColoringEnabled(
                JAVA,
                createTestConfigurationService({ [SEMANTIC_HIGHLIGHTING_SETTING_ID]: true }),
                THEME_OFF,
            ),
        ).toBe(true);
    });

    it("the document's folder decides for its documents", () => {
        const folder = { uri: Uri.file("/repo"), settings: { [SEMANTIC_HIGHLIGHTING_SETTING_ID]: false } };
        const configuration = createTestConfigurationService({}, [folder]);
        expect(isSemanticColoringEnabled(JAVA, configuration, THEME_ON)).toBe(false);
        expect(isSemanticColoringEnabled({ ...JAVA, uri: Uri.file("/b/A.java") }, configuration, THEME_ON)).toBe(true);
    });

    it("language section overrides the value for its language", () => {
        const configuration = createTestConfigurationService({
            "[java]": { [SEMANTIC_HIGHLIGHTING_SETTING_ID]: false },
        });
        expect(isSemanticColoringEnabled(JAVA, configuration, THEME_ON)).toBe(false);
        expect(isSemanticColoringEnabled(TYPESCRIPT, configuration, THEME_ON)).toBe(true);
    });
});
