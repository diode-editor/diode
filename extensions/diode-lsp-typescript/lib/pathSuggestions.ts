import { projectTypeForLanguage } from "./projectConfig.ts";

/** What upstream's `readUnifiedConfig` needs of `WorkspaceConfiguration.inspect`. */
export interface IInspectedSetting<T> {
    readonly globalValue?: T;
    readonly workspaceValue?: T;
    readonly workspaceFolderValue?: T;
}

/** A setting of one section in the document's scope, as `vscode.workspace.getConfiguration(section, scope)` reads it. */
export interface IScopedSettings {
    inspect<T>(section: string, key: string): IInspectedSetting<T> | undefined;
    get<T>(section: string, key: string, fallback: T): T;
}

/**
 * Upstream `CompletionConfiguration.pathSuggestions`: `js/ts.suggest.paths` when the user set it, otherwise the
 * deprecated `javascript.suggest.paths` / `typescript.suggest.paths` of the document's language.
 */
export function pathSuggestionsEnabled(settings: IScopedSettings, languageId: string): boolean {
    const unified = settings.inspect<boolean>("js/ts", "suggest.paths");
    if (
        unified !== undefined &&
        (unified.globalValue !== undefined ||
            unified.workspaceValue !== undefined ||
            unified.workspaceFolderValue !== undefined)
    ) {
        return settings.get("js/ts", "suggest.paths", true);
    }
    return settings.get(projectTypeForLanguage(languageId) ?? "javascript", "suggest.paths", true);
}

/**
 * `vscode.CompletionItemKind.File` and `.Folder` (the middleware sees the client's converted items, not LSP's
 * 17/19): typescript-language-server's kinds for tsserver's `script` and `directory`.
 */
const PATH_KINDS: ReadonlySet<number | undefined> = new Set([16, 18]);

/**
 * Upstream `shouldExcludeCompletionEntry` for `pathSuggestions: false`: no files and folders. Upstream drops
 * `external module name` (package names) too, but typescript-language-server gives it the kind of a namespace,
 * `Module`, so those stay.
 */
export function withoutPathItems<TItem extends { readonly kind?: number }, TList extends { items: TItem[] }>(
    result: TItem[] | TList | null | undefined,
): TItem[] | TList | null | undefined {
    if (result === null || result === undefined) return result;
    if (Array.isArray(result)) return result.filter((item) => !PATH_KINDS.has(item.kind));
    // In place: the client's list is a `vscode.CompletionList`, a copy would be a plain object.
    result.items = result.items.filter((item) => !PATH_KINDS.has(item.kind));
    return result;
}
