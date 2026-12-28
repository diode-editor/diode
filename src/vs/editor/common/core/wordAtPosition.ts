import type { ITextDocument } from "../model/iTextDocument.ts";

import type { IPosition } from "./iPosition.ts";
import type { IWordRange } from "./wordClassification.ts";
import { DEFAULT_WORD_REGEXP, getWordAtText } from "./wordHelper.ts";

/**
 * Upstream `maxLen`, half on either side of the position: the regex is not run over a whole minified file on every
 * cursor move. A word reaching further is cut there.
 */
const SEARCH_REACH = 500;

export interface IWordAtPosition extends IWordRange {
    readonly word: string;
}

/**
 * Upstream `TextModel.getWordAtPosition`: the word by the language's `wordPattern`. Deviation: always the document's
 * language, our tokens do not tell an embedded one. A stale position does not throw: off the lines there is no
 * word, off the line it is clamped.
 */
export function getWordAtPosition(
    document: Pick<ITextDocument, "lineCount" | "getLineContent">,
    { line, character }: IPosition,
    wordPattern: RegExp | undefined,
): IWordAtPosition | null {
    if (line < 0 || line >= document.lineCount) return null;
    const text = document.getLineContent(line);
    const column = Math.max(0, Math.min(character, text.length));
    const isLong = text.length > 2 * SEARCH_REACH;
    const offset = isLong ? Math.max(0, column - SEARCH_REACH) : 0;
    const around = isLong ? text.slice(offset, column + SEARCH_REACH) : text;
    const range = getWordAtText(column - offset, wordPattern ?? DEFAULT_WORD_REGEXP, around);
    if (range === null) return null;
    return { start: offset + range.start, end: offset + range.end, word: around.slice(range.start, range.end) };
}
