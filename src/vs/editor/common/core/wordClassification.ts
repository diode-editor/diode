import {
    getMapForWordSeparators,
    WordCharacterClass,
    type WordCharacterClassifier,
} from "./wordCharacterClassifier.ts";
import { USUAL_WORD_SEPARATORS } from "./wordHelper.ts";

/** The default of `editor.wordSeparators`: for what does not go by the setting, as upstream. */
export const USUAL_WORD_CLASSIFIER = getMapForWordSeparators(USUAL_WORD_SEPARATORS, []);

/** An offset outside the text (a line boundary) is not a word character. */
export function isWordCharAt(classifier: WordCharacterClassifier, text: string, offset: number): boolean {
    return (
        offset >= 0 && offset < text.length && classifier.get(text.charCodeAt(offset)) === WordCharacterClass.Regular
    );
}

/** `[start, end)`. */
export interface IWordRange {
    readonly start: number;
    readonly end: number;
}

/** Like upstream `WordOperations.getWordAtPosition`: a cursor right AFTER a word (`foo|`) is also on the word. */
export function findWordRangeAt(
    classifier: WordCharacterClassifier,
    line: string,
    character: number,
): IWordRange | null {
    const isWord = (offset: number): boolean => isWordCharAt(classifier, line, offset);
    // Upstream `validatePosition`: a position may be one edit stale.
    const caret = Math.max(0, Math.min(Math.trunc(character), line.length));
    if (!isWord(caret) && !isWord(caret - 1)) return null;

    let start = caret;
    while (isWord(start - 1)) start--;
    let end = caret;
    while (isWord(end)) end++;
    return { start, end };
}
