import type { IPosition } from "../../common/core/iPosition.ts";
import type { IRange } from "../../common/core/iRange.ts";
import { getWordAtPosition } from "../../common/core/wordAtPosition.ts";
import type { ITextDocument } from "../../common/model/iTextDocument.ts";

import { findTextMatches } from "./findMatches.ts";

/**
 * VS Code's textual word highlighter (fallback without a document-highlight provider).
 * The word is the language's (`wordPattern`), its occurrences are bounded by the separators, as upstream.
 * The caret just past a word's end is on that word, as in `getWordAtPosition`.
 */
export function computeWordOccurrences(
    document: ITextDocument,
    position: IPosition,
    wordPattern: RegExp | undefined,
): IRange[] {
    const word = getWordAtPosition(document, position, wordPattern);
    if (word === null) return [];
    return findTextMatches(document, word.word, { matchCase: true, wholeWord: true });
}
