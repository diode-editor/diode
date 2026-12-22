import type { ConfigurationModel } from "./configurationModel.ts";
import type { IConfigurationChangeEvent, IConfigurationOverrides } from "./iConfigurationService.ts";

/** Includes language sections: a reader of a key with `overrideIdentifier` must learn about a section edit. */
export function diffConfigurationKeys(prev: ConfigurationModel, next: ConfigurationModel): string[] {
    const changed = new Set(diffTrees(prev, next));
    for (const identifier of diffOverrideIdentifiers(prev, next)) {
        for (const key of diffTrees(prev.getOverride(identifier), next.getOverride(identifier))) changed.add(key);
    }
    return [...changed];
}

export function diffOverrideIdentifiers(prev: ConfigurationModel, next: ConfigurationModel): string[] {
    const identifiers = new Set([...prev.getOverrideIdentifiers(), ...next.getOverrideIdentifiers()]);
    return [...identifiers].filter(
        (identifier) => diffTrees(prev.getOverride(identifier), next.getOverride(identifier)).length > 0,
    );
}

function diffTrees(prev: ConfigurationModel, next: ConfigurationModel): string[] {
    const keys = new Set<string>([...prev.collectKeys(), ...next.collectKeys()]);
    return [...keys].filter((key) => !valuesEqual(prev.get(key), next.get(key)));
}

/** Config is always JSON-compatible. */
export function valuesEqual(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * `affectsConfiguration(q)` holds for both an ancestor (`editor` ← `editor.tabSize`) and a descendant.
 * `valueChanged` narrows an affected key to a resource and a language.
 */
export function createConfigurationChangeEvent(
    affectedKeys: readonly string[],
    overrideIdentifiers: readonly string[] = [],
    valueChanged: (key: string, overrides: IConfigurationOverrides) => boolean = () => true,
): IConfigurationChangeEvent {
    return {
        affectedKeys,
        overrideIdentifiers,
        affectsConfiguration(key: string, overrides?: IConfigurationOverrides): boolean {
            const affected = affectedKeys.some((k) => k === key || k.startsWith(`${key}.`) || key.startsWith(`${k}.`));
            return affected && (overrides === undefined || valueChanged(key, overrides));
        },
    };
}
