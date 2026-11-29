import { isDeepStrictEqual } from "node:util";

/**
 * `contributes.typescriptServerPlugins`, as upstream's `PluginManager` (typescript-language-features
 * `src/tsServer/plugins.ts`) reads them. The server is the stock typescript-language-server: it takes the list as
 * `initializationOptions.plugins` and turns it into tsserver's `--globalPlugins`/`--pluginProbeLocations` itself.
 */

export interface ITsServerPluginExtension {
    readonly extensionPath: string;
    readonly packageJSON: unknown;
}

/** The shape typescript-language-server reads (`PluginManager.readPlugins` in its cli). */
export interface ITsServerPlugin {
    readonly name: string;
    /** tsserver probes `<location>/node_modules/<name>`. */
    readonly location: string;
    readonly languages: readonly string[];
}

/**
 * Deviation: upstream keeps a plugin that may not load into a workspace TypeScript in `--globalPlugins` without a
 * probe location; the server probes every location it gets, so such a plugin is dropped here, with the same result.
 * The flag is applied here and not kept: one TypeScript serves the whole session, so flipping it changes nothing else.
 */
export function readTsServerPlugins(
    extensions: readonly ITsServerPluginExtension[],
    isBundledTypeScript: boolean,
): ITsServerPlugin[] {
    const plugins: ITsServerPlugin[] = [];
    for (const extension of extensions) {
        const contributed = contributesOf(extension.packageJSON)?.typescriptServerPlugins;
        if (!Array.isArray(contributed)) continue;
        for (const entry of contributed) {
            if (!isRecord(entry) || typeof entry.name !== "string") continue;
            if (!isBundledTypeScript && entry.enableForWorkspaceTypeScriptVersions !== true) continue;
            plugins.push({
                name: entry.name,
                location: extension.extensionPath,
                languages: Array.isArray(entry.languages)
                    ? entry.languages.filter((language): language is string => typeof language === "string")
                    : [],
            });
        }
    }
    return plugins;
}

function contributesOf(packageJSON: unknown): Record<string, unknown> | undefined {
    return isRecord(packageJSON) && isRecord(packageJSON.contributes) ? packageJSON.contributes : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

/** Upstream's rule (location, name, languages in order): a change restarts the server. */
export function tsServerPluginsEqual(a: readonly ITsServerPlugin[], b: readonly ITsServerPlugin[]): boolean {
    return isDeepStrictEqual(a, b);
}

/** The server's own modes plus the plugins' languages: their documents are synchronized with tsserver too. */
export function documentLanguages(base: readonly string[], plugins: readonly ITsServerPlugin[]): string[] {
    return [...new Set([...base, ...plugins.flatMap((plugin) => plugin.languages)])];
}
