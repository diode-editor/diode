import { joinVirtualPath } from "../../../../base/common/assets/assetBundleFormat.ts";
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
import { type Snippet, SnippetFile } from "./snippetsFile.ts";

export const SnippetsServiceDIToken = token<SnippetsService>("SnippetsService");

/** Reads an extension file by its virtual asset path. */
export type ExtensionFileReader = (location: string) => Promise<string>;

/** Upstream `snippetExt.toValidSnippet`: `null` — the entry is logged and skipped. */
function validContribution(
    extension: IExtension,
    entry: unknown,
    languages: ReadonlySet<string>,
    logger: ILogger | undefined,
): { readonly language: string | undefined; readonly path: string } | null {
    const { language, path } = (entry ?? {}) as Record<string, unknown>;
    if (typeof path !== "string" || path.trim() === "") {
        logger?.warn(
            `${extension.id}: expected string in \`contributes.snippets.path\`. Provided value: ${String(path)}`,
        );
        return null;
    }
    const hasLanguage = typeof language === "string" && language.trim() !== "";
    if (!hasLanguage && !path.endsWith(".code-snippets")) {
        logger?.warn(
            `${extension.id}: when omitting the language, the value of \`contributes.snippets.path\` must be a \`.code-snippets\`-file. Provided value: ${path}`,
        );
        return null;
    }
    if (hasLanguage && !languages.has(language)) {
        logger?.warn(
            `${extension.id}: unknown language in \`contributes.snippets.language\`. Provided value: ${language}`,
        );
        return null;
    }
    // The asset access takes no `..` segments: a path leaving the extension's folder is refused, as upstream does.
    const relative = path.replace(/^\.\//, "");
    if (relative.split("/").includes("..") || relative.startsWith("/")) {
        logger?.warn(
            `${extension.id}: expected \`contributes.snippets.path\` (${path}) to be inside the extension's folder`,
        );
        return null;
    }
    return { language: hasLanguage ? language : undefined, path: relative };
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
        logger?: ILogger,
    ): void {
        const languages = new Set(this.languages.getRegisteredLanguageIds());
        for (const extension of extensions) {
            const entries = extension.manifest.contributes?.snippets;
            if (entries === undefined) continue;
            if (!Array.isArray(entries)) {
                logger?.warn(`${extension.id}: \`contributes.snippets\` must be an array`);
                continue;
            }
            for (const entry of entries as readonly unknown[]) {
                const valid = validContribution(extension, entry, languages, logger);
                if (valid === null) continue;
                const location = joinVirtualPath(extension.location, valid.path);
                const known = this.files.get(location);
                if (known !== undefined) {
                    if (valid.language !== undefined) known.defaultScopes?.push(valid.language);
                    continue;
                }
                const source = extension.manifest.displayName ?? extension.manifest.name;
                this.files.set(
                    location,
                    new SnippetFile(
                        location,
                        valid.path,
                        valid.language === undefined ? undefined : [valid.language],
                        source,
                        read,
                        logger,
                    ),
                );
            }
        }
    }

    /**
     * Upstream `getSnippets` + `_filterAndSortSnippets` without the usage recency and the disabled snippets (no UI for
     * either yet): the snippets with a prefix for `languageId` that the file at `path` includes, by source, then name.
     */
    public async getSnippets(languageId: string, path: string): Promise<Snippet[]> {
        const selectors = selectorChain(languageId);
        const files = [...this.files.values()].filter(
            (file) => file.defaultScopes === undefined || file.defaultScopes.some((scope) => selectors.includes(scope)),
        );
        await Promise.all(files.map((file) => file.load()));
        const result: Snippet[] = [];
        for (const file of files) file.select(languageId, result);
        return result
            .filter((snippet) => snippet.prefix !== "" && snippet.isFileIncluded(path))
            .sort((a, b) => compare(a.source, b.source) || compare(a.name, b.name));
    }
}

/** `a.b.c` → `a.b.c`, `a.b`, `a`: the selectors `SnippetFile.select` tries. */
function selectorChain(languageId: string): string[] {
    const parts = languageId.split(".");
    return parts.map((_, i) => parts.slice(0, parts.length - i).join("."));
}

function compare(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}
