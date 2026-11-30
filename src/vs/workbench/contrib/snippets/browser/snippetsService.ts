import { joinVirtualPath, validateVirtualPath } from "../../../../base/common/assets/assetBundleFormat.ts";
import { Disposable } from "../../../../base/common/lifecycle.ts";
import {
    type ILanguageConfigurationService,
    LanguageConfigurationServiceDIToken,
} from "../../../../editor/common/languages/iLanguageConfigurationService.ts";
import { type ILanguageService, LanguageServiceDIToken } from "../../../../editor/common/languages/iLanguageService.ts";
import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";
import { EditorServiceDIToken, type IEditorService } from "../../../services/editor/common/editorService.ts";
import { type CompletionService, CompletionServiceDIToken } from "../../suggest/browser/completionService.ts";

import { SnippetCompletionProvider } from "./snippetCompletionProvider.ts";
import { type ExtensionFileReader, selectorChain, type Snippet, SnippetFile } from "./snippetsFile.ts";

export type { ExtensionFileReader } from "./snippetsFile.ts";

export const SnippetsServiceDIToken = token<SnippetsService>("SnippetsService");

/** Upstream `snippetExt.toValidSnippet`: `null` — the entry is logged and skipped. */
function validContribution(
    extension: IExtension,
    entry: unknown,
    languages: ReadonlySet<string>,
    logger: ILogger,
): { readonly language: string | undefined; readonly location: string; readonly path: string } | null {
    const { language, path } = (entry ?? {}) as Record<string, unknown>;
    if (typeof path !== "string" || path.trim() === "") {
        logger.warn(
            `${extension.id}: expected string in \`contributes.snippets.path\`. Provided value: ${String(path)}`,
        );
        return null;
    }
    const hasLanguage = typeof language === "string" && language.trim() !== "";
    if (!hasLanguage && !path.endsWith(".code-snippets")) {
        logger.warn(
            `${extension.id}: when omitting the language, the value of \`contributes.snippets.path\` must be a \`.code-snippets\`-file. Provided value: ${path}`,
        );
        return null;
    }
    if (hasLanguage && !languages.has(language)) {
        logger.warn(
            `${extension.id}: unknown language in \`contributes.snippets.language\`. Provided value: ${language}`,
        );
        return null;
    }
    // The asset access takes no `..` segments: a path leaving the extension's folder is refused, as upstream does.
    const location = joinVirtualPath(extension.location, path);
    try {
        validateVirtualPath(location);
    } catch {
        logger.warn(
            `${extension.id}: expected \`contributes.snippets.path\` (${path}) to be inside the extension's folder`,
        );
        return null;
    }
    return { language: hasLanguage ? language : undefined, location, path: location.slice(extension.location.length) };
}

/**
 * Upstream `SnippetsService` for extension snippets: `contributes.snippets` files, read on the first request for a
 * language they may serve, and their items in the suggest widget. The extension set is fixed for the window, as all
 * contributions are: an installed, removed or disabled extension takes effect on Reload Window.
 */
export class SnippetsService extends Disposable {
    public static dependencies = [
        LanguageServiceDIToken,
        LanguageConfigurationServiceDIToken,
        EditorServiceDIToken,
        CompletionServiceDIToken,
    ] as const;

    private readonly files = new Map<string, SnippetFile>();

    public constructor(
        private readonly languages: ILanguageService,
        languageConfigurations: ILanguageConfigurationService,
        editors: IEditorService,
        completion: CompletionService,
    ) {
        super();
        this.register(
            completion.setSnippetSuggestSupport(new SnippetCompletionProvider(this, editors, languageConfigurations)),
        );
    }

    /**
     * Upstream `_initExtensionSnippets`. A file named by several entries is one file serving all their languages;
     * nothing is read here.
     */
    public registerExtensionSnippets(
        extensions: readonly IExtension[],
        read: ExtensionFileReader,
        logger: ILogger,
    ): void {
        const languages = new Set(this.languages.getRegisteredLanguageIds());
        const byLocation = new Map<string, { path: string; scopes: string[] | undefined; source: string }>();
        for (const extension of extensions) {
            const entries = extension.manifest.contributes?.snippets;
            if (entries === undefined) continue;
            if (!Array.isArray(entries)) {
                logger.warn(`${extension.id}: \`contributes.snippets\` must be an array`);
                continue;
            }
            for (const entry of entries as readonly unknown[]) {
                const valid = validContribution(extension, entry, languages, logger);
                if (valid === null) continue;
                const known = byLocation.get(valid.location);
                if (known === undefined) {
                    byLocation.set(valid.location, {
                        path: valid.path,
                        scopes: valid.language === undefined ? undefined : [valid.language],
                        source: extension.manifest.displayName ?? extension.manifest.name,
                    });
                    continue;
                }
                // Stryker disable next-line ConditionalExpression: equivalent — an undefined scope never equals a language id
                if (valid.language !== undefined) known.scopes?.push(valid.language);
            }
        }
        for (const [location, { path, scopes, source }] of byLocation) {
            this.files.set(location, new SnippetFile(location, path, scopes, source, read, logger));
        }
    }

    /**
     * Upstream `getSnippets` + `_filterAndSortSnippets` without the usage recency and the disabled snippets (no UI for
     * either yet): the snippets for `languageId` that the file at `path` includes (any file without one), by source,
     * then name; those without a prefix only with `includeNoPrefixSnippets`.
     */
    public async getSnippets(
        languageId: string,
        path: string | undefined,
        options: { readonly includeNoPrefixSnippets?: boolean } = {},
    ): Promise<Snippet[]> {
        const files = this.filesFor(languageId);
        await Promise.all(files.map((file) => file.load()));
        return selectSnippets(files, languageId, path, options.includeNoPrefixSnippets === true);
    }

    /**
     * Upstream `getSnippetsSync`: what the files read so far hold; the rest start loading and count on a later call.
     * For tab completion, which decides on every caret move.
     */
    public getSnippetsSync(languageId: string, path: string): Snippet[] {
        const files = this.filesFor(languageId);
        for (const file of files) void file.load();
        return selectSnippets(files, languageId, path, false);
    }

    private filesFor(languageId: string): SnippetFile[] {
        const selectors = selectorChain(languageId);
        return [...this.files.values()].filter(
            (file) => file.defaultScopes === undefined || file.defaultScopes.some((scope) => selectors.includes(scope)),
        );
    }
}

function selectSnippets(
    files: readonly SnippetFile[],
    languageId: string,
    path: string | undefined,
    includeNoPrefixSnippets: boolean,
): Snippet[] {
    const result: Snippet[] = [];
    for (const file of files) file.select(languageId, result);
    return result
        .filter(
            (snippet) =>
                (includeNoPrefixSnippets || snippet.prefix !== "") &&
                (path === undefined || snippet.isFileIncluded(path)),
        )
        .sort((a, b) => compare(a.source, b.source) || compare(a.name, b.name));
}

function compare(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}
