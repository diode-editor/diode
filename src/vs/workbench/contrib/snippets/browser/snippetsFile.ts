import { parse as parseJsonc, type ParseError, printParseErrorCode } from "jsonc-parser";

import { matchGlob } from "../../../../base/common/glob.ts";
import type { Uri } from "../../../../base/common/uri.ts";
import { SnippetParser, Variable } from "../../../../editor/contrib/snippet/browser/snippetParser.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";

/** Reads a snippets file: an extension's by its virtual asset path, a user or workspace one by its path. */
export type ExtensionFileReader = (location: string) => Promise<string>;

/** Upstream `SnippetSource`: the order of the groups in the suggest widget and in Insert Snippet. */
export enum SnippetSource {
    User = 1,
    Workspace = 2,
    Extension = 3,
}

/** `a.b.c` → `a.b.c`, `a.b`, `a`: upstream `_scopeSelect` also serves `a.b` the snippets of `a`. */
export function selectorChain(languageId: string): string[] {
    const parts = languageId.split(".");
    return parts.map((_, i) => parts.slice(0, parts.length - i).join("."));
}

/** What {@link Snippet.isFileIncluded} matches of a document: the file system path, or the path of another scheme. */
export function snippetPathOf(uri: Uri): string {
    return uri.scheme === "file" ? uri.fsPath : uri.path;
}

/** Upstream `Snippet` (`snippetsFile.ts`). */
export class Snippet {
    public readonly prefixLow: string;
    private usesSelectionValue: boolean | undefined;

    public constructor(
        public readonly isFileTemplate: boolean,
        public readonly scopes: readonly string[],
        public readonly name: string,
        public readonly prefix: string,
        public readonly description: string,
        public readonly body: string,
        /** The extension's display name, or `User Snippet`, `Global User Snippet`, `Workspace Snippet`. */
        public readonly source: string,
        public readonly snippetSource: SnippetSource,
        /** `<path in the extension>/<name>`, `<file name>/<name>` otherwise: stable across windows. */
        public readonly snippetIdentifier: string,
        public readonly include?: readonly string[],
        public readonly exclude?: readonly string[],
    ) {
        this.prefixLow = prefix.toLowerCase();
    }

    /** Upstream `usesSelection`: the body has `$TM_SELECTED_TEXT` or `$SELECTION` (Surround with Snippet offers it). */
    public get usesSelection(): boolean {
        this.usesSelectionValue ??= usesSelectionVariable(this.body);
        return this.usesSelectionValue;
    }

    /**
     * Upstream `isFileIncluded`: a pattern with `/` matches the whole path, otherwise the file name; case is
     * ignored. Exclusion wins; with `include`, only a match is in.
     */
    public isFileIncluded(path: string): boolean {
        const fileName = path.slice(path.lastIndexOf("/") + 1);
        const matches = (pattern: string): boolean =>
            matchGlob(pattern.toLowerCase(), (pattern.includes("/") ? path : fileName).toLowerCase());
        // Upstream drops blank patterns; a blank glob matches only an empty name, and a document's never is.
        if (this.exclude?.some(matches) === true) return false;
        return this.include?.some(matches) ?? true;
    }
}

/** Upstream `SnippetBodyInsights.usesSelectionVariable`. */
function usesSelectionVariable(body: string): boolean {
    let found = false;
    new SnippetParser().parse(body).walk((marker) => {
        found ||= marker instanceof Variable && (marker.name === "SELECTION" || marker.name === "TM_SELECTED_TEXT");
        return !found;
    });
    return found;
}

interface IJsonSnippet {
    readonly isFileTemplate?: unknown;
    readonly body?: unknown;
    readonly scope?: unknown;
    readonly prefix?: unknown;
    readonly description?: unknown;
    readonly include?: unknown;
    readonly exclude?: unknown;
}

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
    // Stryker disable next-line ConditionalExpression: equivalent — a primitive that passes yields no snippet: neither it nor its entries have a `body`
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Upstream `isJsonSerializedSnippet`: an object with a truthy `body`; anything else is a group of snippets. */
function isJsonSnippet(value: unknown): value is IJsonSnippet {
    return isObject(value) && Boolean(value.body);
}

/** Upstream: an empty string is no list, an empty array is one (an empty `include` lets no file in). */
function stringList(value: unknown): readonly string[] | undefined {
    if (typeof value === "string") return value === "" ? undefined : [value];
    return Array.isArray(value) ? (value as string[]) : undefined;
}

/**
 * Upstream `SnippetFile`: read on the first {@link load}, then kept; a file changed on disk is a new object.
 * `defaultScopes` — the languages of `contributes.snippets` entries naming this file, or the language of a user
 * `<language>.json`; without one each snippet's `scope` decides.
 */
export class SnippetFile {
    public readonly data: Snippet[] = [];
    /** A `.code-snippets` file: its snippets name their languages in `scope`. */
    public readonly isGlobalSnippets: boolean;
    private loading: Promise<void> | undefined;

    public constructor(
        public readonly snippetSource: SnippetSource,
        /** Virtual asset path of an extension file, a file system path otherwise. */
        public readonly location: string,
        /** The path inside the extension or the file name: the prefix of a snippet's identifier. */
        private readonly relativePath: string,
        public readonly defaultScopes: readonly string[] | undefined,
        private readonly source: string,
        /** Reads {@link location}. */
        private readonly read: ExtensionFileReader,
        private readonly logger: ILogger,
    ) {
        this.isGlobalSnippets = location.endsWith(".code-snippets");
    }

    /**
     * Upstream `select`: a user `<language>.json` serves exactly that language (`_filepathSelect`); otherwise
     * `_scopeSelect` — a snippet without scopes is for every language, `a.b` also takes the snippets of `a`.
     */
    public select(languageId: string, bucket: Snippet[]): void {
        if (this.snippetSource !== SnippetSource.Extension && this.defaultScopes !== undefined) {
            if (this.defaultScopes.includes(languageId)) bucket.push(...this.data);
            return;
        }
        for (const selector of selectorChain(languageId)) {
            for (const snippet of this.data) {
                if (snippet.scopes.length === 0 || snippet.scopes.includes(selector)) bucket.push(snippet);
            }
        }
    }

    /** Never rejects: an unreadable file is a log line and no snippets. */
    public load(): Promise<void> {
        this.loading ??= this.read(this.location).then(
            (content) => {
                this.parse(content);
            },
            (err: unknown) => {
                this.logger.error(`Failed to read snippets ${this.location}`, err);
            },
        );
        return this.loading;
    }

    private parse(content: string): void {
        const errors: ParseError[] = [];
        // Upstream's parser is as lenient: comments and trailing commas are fine, a broken part is skipped.
        const parsed: unknown = parseJsonc(content, errors, { allowTrailingComma: true });
        for (const err of errors) {
            this.logger.warn(
                `JSON parse error in ${this.location} at offset ${String(err.offset)}: ${printParseErrorCode(err.error)}`,
            );
        }
        if (!isObject(parsed)) return;
        for (const [name, entry] of Object.entries(parsed)) {
            if (isJsonSnippet(entry)) {
                this.parseSnippet(name, entry);
            } else if (isObject(entry)) {
                for (const [innerName, inner] of Object.entries(entry)) {
                    if (isObject(inner)) this.parseSnippet(innerName, inner);
                }
            }
        }
    }

    /** Upstream `_parseSnippet`: one snippet per prefix of the array; a body that is not text is skipped. */
    private parseSnippet(name: string, snippet: IJsonSnippet): void {
        const body = Array.isArray(snippet.body) ? snippet.body.join("\n") : snippet.body;
        if (typeof body !== "string") return;
        const description = Array.isArray(snippet.description)
            ? snippet.description.join("\n")
            : typeof snippet.description === "string"
              ? snippet.description
              : "";
        const scopes =
            this.defaultScopes ??
            (typeof snippet.scope === "string"
                ? snippet.scope
                      .split(",")
                      .map((scope) => scope.trim())
                      .filter((scope) => scope !== "")
                : []);
        const prefixes = Array.isArray(snippet.prefix) ? (snippet.prefix as unknown[]) : [snippet.prefix];
        for (const prefix of prefixes) {
            this.data.push(
                new Snippet(
                    Boolean(snippet.isFileTemplate),
                    scopes,
                    name,
                    typeof prefix === "string" ? prefix : "",
                    description,
                    body,
                    this.source,
                    this.snippetSource,
                    `${this.relativePath}/${name}`,
                    stringList(snippet.include),
                    stringList(snippet.exclude),
                ),
            );
        }
    }
}
