import {
    createConfigurationChangeEvent,
    diffConfigurationKeys,
    diffOverrideIdentifiers,
} from "./configurationChangeEvent.ts";
import { ConfigurationModel } from "./configurationModel.ts";
import type { IConfigurationPropertySchema } from "./configurationRegistry.ts";
import { languageConfiguration, sanitizeConfiguration } from "./configurationValidation.ts";
import type { IConfigurationChangeEvent, IConfigurationOverrides } from "./iConfigurationService.ts";

/**
 * `merged` is the raw merge of `layers` (lowest first, the same layers every time); read models are schema-validated,
 * per-language ones lazily. A change is diffed layer by layer, as upstream's `compareAndUpdate*Configuration`: a key
 * added with its default value leaves `merged` as it was, yet `inspect()` sees it.
 */
export class ConfigurationSnapshot {
    private readonly base: ConfigurationModel;
    private readonly languages = new Map<string, ConfigurationModel>();

    public readonly merged: ConfigurationModel;

    public constructor(
        private readonly layers: readonly ConfigurationModel[],
        private readonly schemas: ReadonlyMap<string, IConfigurationPropertySchema>,
    ) {
        this.merged = ConfigurationModel.merge(...layers);
        this.base = sanitizeConfiguration(this.merged, schemas);
    }

    public model(overrides?: IConfigurationOverrides): ConfigurationModel {
        const identifier = overrides?.overrideIdentifier;
        // Stryker disable next-line ConditionalExpression: without a language the section path yields an equal model (no section); the branch saves a rebuild
        if (identifier === undefined) return this.base;
        let model = this.languages.get(identifier);
        if (model === undefined) {
            model = languageConfiguration(this.merged, identifier, this.schemas);
            this.languages.set(identifier, model);
        }
        return model;
    }

    public changeFrom(prev: ConfigurationSnapshot): IConfigurationChangeEvent | null {
        const pairs = this.layers.map((layer, i) => [prev.layers[i] ?? ConfigurationModel.EMPTY, layer] as const);
        const affectedKeys = new Set(pairs.flatMap(([before, after]) => diffConfigurationKeys(before, after)));
        if (affectedKeys.size === 0) return null;
        const identifiers = new Set(pairs.flatMap(([before, after]) => diffOverrideIdentifiers(before, after)));
        return createConfigurationChangeEvent([...affectedKeys], [...identifiers]);
    }
}
