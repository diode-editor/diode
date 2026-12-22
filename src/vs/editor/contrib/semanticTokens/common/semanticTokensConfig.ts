import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import type { ILanguageFeatureTarget } from "../../../common/languageFeatureRegistry.ts";
import type { ISemanticTokenStyleResolver } from "../../../common/languages/iSemanticTokenStyleResolver.ts";
import { textResourceOverrides } from "../../../common/services/textResourceOverrides.ts";

export const SEMANTIC_HIGHLIGHTING_SETTING_ID = "editor.semanticHighlighting.enabled";

/** Upstream `isSemanticColoringEnabled`: `configuredByTheme` is the active theme's flag. */
export function isSemanticColoringEnabled(
    document: ILanguageFeatureTarget,
    configuration: IConfigurationService,
    theme: ISemanticTokenStyleResolver,
): boolean {
    const setting = configuration.get(SEMANTIC_HIGHLIGHTING_SETTING_ID, textResourceOverrides(document));
    if (typeof setting === "boolean") {
        return setting;
    }
    return theme.semanticHighlighting;
}
