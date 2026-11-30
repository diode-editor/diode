import { createRange, type IRange } from "../../../../editor/common/core/iRange.ts";
import type { IWordRange } from "../../../../editor/common/core/wordClassification.ts";
import { DEFAULT_WORD_REGEXP } from "../../../../editor/common/core/wordHelper.ts";
import {
    CompletionItemInsertTextRule,
    type CompletionItemProvider,
    type ICompletionItemRanges,
    type ICompletionRequest,
    type ICoreCompletionItem,
    type ICoreCompletionResult,
    type ICoreResolvedCompletion,
} from "../../../../editor/common/languages/iCompletionSource.ts";
import type { ILanguageConfigurationService } from "../../../../editor/common/languages/iLanguageConfigurationService.ts";
import { EMPTY_LANGUAGE_CONFIGURATION } from "../../../../editor/common/languages/languageConfiguration.ts";
import { SnippetParser } from "../../../../editor/contrib/snippet/browser/snippetParser.ts";
import type { IEditorService } from "../../../services/editor/common/editorService.ts";
import { KIND_SNIPPET } from "../../suggest/browser/completionService.ts";

import { type Snippet, snippetPathOf, SnippetSource } from "./snippetsFile.ts";

const ID_PREFIX = "snippet:";

export interface ISnippetSource {
    getSnippets(languageId: string, path: string): Promise<Snippet[]>;
}

interface IAnchor {
    readonly start: number;
    readonly prefixLow: string;
    /** Only a prefix starting with whitespace may match from here. */
    readonly isWhitespace: boolean;
}

/**
 * Upstream `isPatternInWord`: the pattern's characters appear in the word in order. `fuzzyMatchLower` would also
 * build match indices and a score, per snippet and anchor on every keystroke.
 */
function isPatternInWord(patternLow: string, wordLow: string): boolean {
    let patternPos = 0;
    // Past the pattern's end `patternLow[patternPos]` is undefined and matches nothing.
    for (const char of wordLow) if (char === patternLow[patternPos]) patternPos++;
    return patternPos === patternLow.length;
}

/** `char` is one character or `""` (`charAt` out of the line). */
function isWhitespace(char: string): boolean {
    return /\s/.test(char);
}

/** Every match of the word pattern, in one pass: `getWordAtText` would compile and rescan the line per column. */
function* wordRanges(line: string, wordPattern: RegExp): Generator<IWordRange> {
    const regex = new RegExp(wordPattern.source, `${wordPattern.flags.replace("g", "")}g`);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(line)) !== null) {
        yield { start: match.index, end: regex.lastIndex };
        // An empty match does not advance `lastIndex`.
        if (match[0].length === 0) regex.lastIndex++;
    }
}

/**
 * Upstream `SnippetCompletionProvider`, 0-based: a snippet is offered when its prefix matches the text from an anchor
 * (a word start or any non-word character before the caret) up to the end of the word at the caret, so `#reg` finds
 * `#region` and `-dis` finds `markdownlint-disable`. After whitespace or on an empty line every snippet is offered.
 * The language is the document's: upstream asks the embedded language at the caret.
 */
export class SnippetCompletionProvider implements CompletionItemProvider {
    public readonly triggerCharacters: readonly string[] = [];
    private readonly byId = new Map<string, Snippet>();

    public constructor(
        private readonly snippets: ISnippetSource,
        private readonly editors: IEditorService,
        private readonly languageConfigurations: ILanguageConfigurationService,
    ) {}

    public async provideCompletionItems(request: ICompletionRequest): Promise<ICoreCompletionResult> {
        const editor = this.editors.getActiveEditor();
        if (editor?.uri.toString() !== request.uri) return { items: [], isIncomplete: false };
        const snippets = new Set(await this.snippets.getSnippets(request.languageId, snippetPathOf(editor.uri)));

        const lineNumber = request.line;
        const caret = request.character;
        const line = editor.viewState.document.getLineContent(lineNumber);
        const lineLow = line.toLowerCase();
        const configuration = this.languageConfigurations.get(request.languageId) ?? EMPTY_LANGUAGE_CONFIGURATION;
        const words = [...wordRanges(line, configuration.wordPattern ?? DEFAULT_WORD_REGEXP)];
        // `getWordAtText`: the first word touching the column.
        const wordAt = (character: number): IWordRange | undefined =>
            words.find((range) => range.start <= character && character <= range.end);
        const word = wordAt(caret) ?? { start: caret, end: caret };
        const anchors = this.anchors(lineLow.slice(0, word.end), word, wordAt);
        // An auto-closed character right of the caret is eaten when the prefix is the pair: `()` typed as `(`.
        const closedAtCaret = configuration.autoClosingPairs.filter((pair) => pair.close === lineLow[caret]);

        const items: ICoreCompletionItem[] = [];
        for (const snippet of snippets) {
            const candidate = anchors.find(
                (anchor) =>
                    (!anchor.isWhitespace || isWhitespace(snippet.prefixLow.charAt(0))) &&
                    isPatternInWord(anchor.prefixLow, snippet.prefixLow),
            );
            if (candidate === undefined) continue;

            const typed = caret - candidate.start;
            const rest = snippet.prefixLow.slice(typed);
            let end = lineLow.startsWith(rest, caret) ? caret + rest.length : caret;
            const eats = closedAtCaret.some(
                (pair) =>
                    pair.open === lineLow[candidate.start] &&
                    snippet.prefix.startsWith(pair.open) &&
                    snippet.prefix.endsWith(pair.close),
            );
            if (eats) end++;
            items.push(
                this.item(snippet, {
                    insert: createRange(lineNumber, candidate.start, lineNumber, caret),
                    replace: createRange(lineNumber, candidate.start, lineNumber, end),
                }),
            );
            snippets.delete(snippet);
        }

        // An empty line needs no case of its own: its only anchor has an empty prefix, which matches every snippet.
        if (isWhitespace(lineLow.charAt(caret - 1))) {
            for (const snippet of snippets) {
                const replaceEnd = lineLow.startsWith(snippet.prefixLow, caret)
                    ? caret + snippet.prefixLow.length
                    : caret;
                items.push(
                    this.item(snippet, {
                        insert: createRange(lineNumber, caret, lineNumber, caret),
                        replace: createRange(lineNumber, caret, lineNumber, replaceEnd),
                    }),
                );
            }
        }
        return { items, isIncomplete: false };
    }

    public resolveCompletionItem(id: string): Promise<ICoreResolvedCompletion | null> {
        return resolveSnippetCompletion(this.byId.get(id));
    }

    /** Upstream `_computeSnippetPositions`: every column before the word, words skipped, plus the word's start. */
    private anchors(
        lineWithWordLow: string,
        word: IWordRange,
        wordAt: (character: number) => IWordRange | undefined,
    ): IAnchor[] {
        const anchor = (start: number): IAnchor => ({
            start,
            prefixLow: lineWithWordLow.slice(start),
            isWhitespace: isWhitespace(lineWithWordLow.charAt(start)),
        });
        const result: IAnchor[] = [];
        for (let column = 0; column < word.start; column++) {
            result.push(anchor(column));
            const before = wordAt(column);
            if (before !== undefined) {
                column = before.end;
                // The character right after a word is always an anchor.
                result.push(anchor(before.end));
            }
        }
        if (word.end > word.start || result.length === 0) result.push(anchor(word.start));
        return result;
    }

    private item(snippet: Snippet, range: ICompletionItemRanges): ICoreCompletionItem {
        const item = snippetCompletion(snippet, range);
        this.byId.set(item.id, snippet);
        return item;
    }
}

/** Upstream `SnippetCompletion`; `z-` sorts extension snippets after user and workspace ones (`a-`). */
export function snippetCompletion(
    snippet: Snippet,
    range: IRange | ICompletionItemRanges,
): ICoreCompletionItem & {
    readonly id: string;
} {
    return {
        id: ID_PREFIX + snippet.snippetIdentifier,
        label: snippet.prefix,
        labelDescription: snippet.name,
        kind: KIND_SNIPPET,
        detail: snippet.description || snippet.name,
        insertText: snippet.body,
        insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
        sortText: `${snippet.snippetSource === SnippetSource.Extension ? "z" : "a"}-${snippet.prefix}`,
        range,
    };
}

/** Upstream `resolve`: the body as it would be inserted, without tab stops. */
export function resolveSnippetCompletion(snippet: Snippet | undefined): Promise<ICoreResolvedCompletion | null> {
    return Promise.resolve(snippet === undefined ? null : { documentation: SnippetParser.asInsertText(snippet.body) });
}
