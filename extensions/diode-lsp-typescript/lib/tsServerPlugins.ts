/**
 * `contributes.typescriptServerPlugins`, as upstream's `PluginManager` (typescript-language-features
 * `src/tsServer/plugins.ts`) reads them. The server is the stock typescript-language-server: it takes the list as
 * `initializationOptions.plugins` and turns it into tsserver's `--globalPlugins`/`--pluginProbeLocations` itself.
 */

export interface ITsServerPluginExtension {
    readonly extensionPath: string;
    readonly packageJSON: unknown;
}

export interface ITsServerPlugin {
    readonly name: string;
    /** tsserver probes `<location>/node_modules/<name>`. */
    readonly location: string;
    readonly enableForWorkspaceTypeScriptVersions: boolean;
    readonly languages: readonly string[];
}

/**
 * Deviation: upstream keeps a plugin that may not load into a workspace TypeScript in `--globalPlugins` without a
 * probe location; the server probes every location it gets, so such a plugin is dropped here, with the same result.
 */
export function readTsServerPlugins(
    extensions: readonly ITsServerPluginExtension[],
    isBundledTypeScript: boolean,
): ITsServerPlugin[] {
    const plugins: ITsServerPlugin[] = [];
    for (const extension of extensions) {
        const contributed = contributedPlugins(extension.packageJSON);
        for (const entry of contributed) {
            if (!isRecord(entry) || typeof entry.name !== "string") continue;
            const enableForWorkspaceTypeScriptVersions = entry.enableForWorkspaceTypeScriptVersions === true;
            if (!isBundledTypeScript && !enableForWorkspaceTypeScriptVersions) continue;
            plugins.push({
                name: entry.name,
                location: extension.extensionPath,
                enableForWorkspaceTypeScriptVersions,
                languages: Array.isArray(entry.languages)
                    ? entry.languages.filter((language): language is string => typeof language === "string")
                    : [],
            });
        }
    }
    return plugins;
}

function contributedPlugins(packageJSON: unknown): readonly unknown[] {
    if (!isRecord(packageJSON) || !isRecord(packageJSON.contributes)) return [];
    const plugins = packageJSON.contributes.typescriptServerPlugins;
    return Array.isArray(plugins) ? plugins : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

/** Upstream's rule: a change of any of these restarts the server. */
export function tsServerPluginsEqual(a: readonly ITsServerPlugin[], b: readonly ITsServerPlugin[]): boolean {
    return (
        a.length === b.length &&
        a.every(
            (plugin, i) =>
                plugin.location === b[i].location &&
                plugin.name === b[i].name &&
                plugin.enableForWorkspaceTypeScriptVersions === b[i].enableForWorkspaceTypeScriptVersions &&
                plugin.languages.length === b[i].languages.length &&
                plugin.languages.every((language, j) => language === b[i].languages[j]),
        )
    );
}

/** The server's own modes plus the plugins' languages: their documents are synchronized with tsserver too. */
export function documentLanguages(base: readonly string[], plugins: readonly ITsServerPlugin[]): string[] {
    return [...new Set([...base, ...plugins.flatMap((plugin) => plugin.languages)])];
}

/** The shape typescript-language-server reads (`PluginManager.readPlugins` in its cli). */
export function initializationPlugins(
    plugins: readonly ITsServerPlugin[],
): { name: string; location: string; languages: string[] }[] {
    return plugins.map((plugin) => ({
        name: plugin.name,
        location: plugin.location,
        languages: [...plugin.languages],
    }));
}
