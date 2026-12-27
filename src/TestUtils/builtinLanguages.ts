import { createDevAssetAccess } from "../vs/base/node/assets/createDefaultAssetAccess.ts";
import { scanExtensions } from "../vs/platform/extensions/common/extensionScanner.ts";
import { NULL_LOGGER } from "../vs/platform/log/common/nullLogService.ts";
import { LanguageConfigurationService } from "../vs/workbench/services/language/common/languageConfigurationService.ts";
import { LanguageRegistry } from "../vs/workbench/services/language/common/languageRegistry.ts";

/**
 * The languages of the real builtin packs, through the production bootstrap chain: catches what tests on
 * synthetic data miss, i.e. real JSONC and joining the virtual path from the manifest.
 */
export async function createBuiltinLanguages(): Promise<{
    readonly languages: LanguageRegistry;
    readonly configurations: LanguageConfigurationService;
}> {
    const assets = createDevAssetAccess();
    const languages = new LanguageRegistry();
    for (const extension of await scanExtensions(assets, "Extensions/builtin/", {}, NULL_LOGGER)) {
        languages.register(extension);
    }
    return { languages, configurations: new LanguageConfigurationService(assets, languages, NULL_LOGGER) };
}
