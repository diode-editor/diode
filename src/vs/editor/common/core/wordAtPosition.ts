import type { ITextDocument } from "../model/iTextDocument.ts";

import { clampPositionToDocument, type IPosition } from "./iPosition.ts";
import type { IWordRange } from "./wordClassification.ts";
import { DEFAULT_WORD_REGEXP, getWordAtText } from "./wordHelper.ts";

/** Upstream `maxLen`: the regex is not run over a whole minified file on every cursor move. */
const MAX_LENGTH = 1000;

export interface IWordAtPosition extends IWordRange {
    readonly word: string;
}

/**
 * Upstream `TextModel.getWordAtPosition`: the word by the language's `wordPattern`. Deviation: always the document's
 * language, our tokens do not tell an embedded one. A stale position is clamped, as upstream.
 */
export function getWordAtPosition(
    document: Pick<ITextDocument, "lineCount" | "getLineLength" | "getLineContent">,
    position: IPosition,
    wordPattern: RegExp | undefined,
): IWordAtPosition | null {
    const { line, character } = clampPositionToDocument(document, position);
    const text = document.getLineContent(line);
    const search = text.length > MAX_LENGTH ? getWordNearby : getWordAtText;
    const range = search(character, wordPattern ?? DEFAULT_WORD_REGEXP, text);
    return range === null ? null : { ...range, word: text.slice(range.start, range.end) };
}

/** {@link getWordAtText} in half of {@link MAX_LENGTH} on either side: a word reaching further is cut there. */
function getWordNearby(character: number, wordPattern: RegExp, text: string): IWordRange | null {
    const offset = Math.max(0, character - MAX_LENGTH / 2);
    const nearby = text.slice(offset, character + MAX_LENGTH / 2);
    const range = getWordAtText(character - offset, wordPattern, nearby);
    return range === null ? null : { start: offset + range.start, end: offset + range.end };
}
