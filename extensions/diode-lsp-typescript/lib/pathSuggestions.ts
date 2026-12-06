import { projectTypeForLanguage } from "./projectConfig.ts";

/** What upstream's `readUnifiedConfig` needs of `WorkspaceConfiguration.inspect`. */
export interface IInspectedSetting<T> {
    readonly globalValue?: T;
    readonly workspaceValue?: T;
    readonly workspaceFolderValue?: T;
}

/** What `vscode.workspace.getConfiguration(section, document)` gives. */
export interface ISectionSettings {
    inspect<T>(key: string): IInspectedSetting<T> | undefined;
    get<T>(key: string, fallback: T): T;
}

/**
 * Upstream `CompletionConfiguration.pathSuggestions`: `js/ts.suggest.paths` when the user set it, otherwise the
 * deprecated `javascript.suggest.paths` / `typescript.suggest.paths` of the document's language.
 */
export function pathSuggestionsEnabled(section: (name: string) => ISectionSettings, languageId: string): boolean {
    const unifiedSection = section("js/ts");
    const unified = unifiedSection.inspect<boolean>("suggest.paths");
    if (
        unified !== undefined &&
        (unified.globalValue !== undefined ||
            unified.workspaceValue !== undefined ||
            unified.workspaceFolderValue !== undefined)
    ) {
        return unifiedSection.get("suggest.paths", true);
    }
    return section(projectTypeForLanguage(languageId) ?? "javascript").get("suggest.paths", true);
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
    const keep = (items: TItem[]): TItem[] => items.filter((item) => !PATH_KINDS.has(item.kind));
    if (result === null || result === undefined) return result;
    if (Array.isArray(result)) return keep(result);
    // In place: the client's list is a `vscode.CompletionList`, a copy would be a plain object.
    result.items = keep(result.items);
    return result;
}
