import type { IConfigurationOverrides } from "../../../platform/configuration/common/iConfigurationService.ts";
import type { ILanguageFeatureTarget } from "../languageFeatureRegistry.ts";

/**
 * How a setting of an editor or a text model is read (upstream `ITextResourceConfigurationService`): with the layer of
 * its folder and the section of its language. Without a document, neither.
 */
export function textResourceOverrides(document: ILanguageFeatureTarget | null | undefined): IConfigurationOverrides {
    return { resource: document?.uri, overrideIdentifier: document?.languageId };
}
