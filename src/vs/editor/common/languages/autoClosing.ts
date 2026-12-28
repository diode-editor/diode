import type { CharacterPair } from "../../../platform/extensions/common/iLanguageConfiguration.ts";
import type { WordCharacterClassifier } from "../core/wordCharacterClassifier.ts";
import { isWordCharAt } from "../core/wordClassification.ts";
import { StandardTokenType } from "../encodedTokenAttributes.ts";

import type { IResolvedAutoClosingPair } from "./languageConfiguration.ts";

/**
 * Deliberate simplification compared to VS Code: typeover fires when the next character matches,
 * without tracking "we inserted this character" (`autoClosingOvertype: "auto"` is stricter).
 */

export type AutoCloseDecision =
    | { readonly kind: "typeover" }
    | { readonly kind: "autoClose"; readonly close: string }
    | { readonly kind: "plain" };

/** What the tokenizer says about the caret position. */
export interface IAutoCloseTokens {
    /** The type of the token before the caret. */
    readonly before: StandardTokenType;
    /** The type `character` would get if it were typed at the caret. */
    typeIfInserting(character: string): StandardTokenType;
}

export interface IAutoClosePlanParams {
    /** Exactly one character. */
    readonly typedChar: string;
    readonly lineContent: string;
    readonly column: number;
    readonly autoClosingPairs: readonly IResolvedAutoClosingPair[];
    readonly autoCloseBefore: string;
    /** Of `editor.wordSeparators`. */
    readonly wordClassifier: WordCharacterClassifier;
    /** Asked only once a pair matches; `undefined`: exact tokens are not cheap to get, nothing is closed then. */
    readonly getTokens: () => IAutoCloseTokens | undefined;
}

/** `other` has no name here: as upstream, `notIn: ["other"]` excludes nothing. */
const NOT_IN_NAMES = {
    [StandardTokenType.Other]: undefined,
    [StandardTokenType.Comment]: "comment",
    [StandardTokenType.String]: "string",
    [StandardTokenType.RegEx]: "regex",
} as const;

const NEUTRAL_CHARACTERS = Array.from("0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ");

/** Upstream `StandardAutoClosingPairConditional.isOK`. */
function isAllowedIn(pair: IResolvedAutoClosingPair, type: StandardTokenType): boolean {
    return !pair.notIn.some((name) => name === NOT_IN_NAMES[type]);
}

/**
 * The token before the caret does not tell whether a quote would start a string or end one, so, as upstream,
 * the tokenizer is also asked what a neutral character typed here would be.
 */
function isAllowedAtCaret(pair: IResolvedAutoClosingPair, tokens: IAutoCloseTokens): boolean {
    // The probe tokenizes the line once more: spare the brackets, which are allowed anywhere.
    if (pair.notIn.length === 0) return true;
    if (!isAllowedIn(pair, tokens.before)) return false;
    const neutral = NEUTRAL_CHARACTERS.find((char) => !pair.open.includes(char) && !pair.close.includes(char));
    return neutral === undefined || isAllowedIn(pair, tokens.typeIfInserting(neutral));
}

/** For ONE collapsed cursor. */
export function planAutoClose(params: IAutoClosePlanParams): AutoCloseDecision {
    const { typedChar, lineContent, column, autoClosingPairs, autoCloseBefore, wordClassifier, getTokens } = params;
    const next = lineContent.at(column);

    if (next === typedChar && autoClosingPairs.some((pair) => pair.close === typedChar)) {
        return { kind: "typeover" };
    }

    // A pair may open with several characters (`/**` → ` */`): match the tail of
    // "text before the cursor + typed character", preferring the longest.
    const textWithChar = lineContent.slice(0, column) + typedChar;
    let matched: IResolvedAutoClosingPair | undefined;
    for (const pair of autoClosingPairs) {
        if (!pair.open.endsWith(typedChar) || !textWithChar.endsWith(pair.open)) continue;
        if (matched === undefined || pair.open.length > matched.open.length) matched = pair;
    }
    if (matched === undefined) return { kind: "plain" };

    if (next !== undefined && !autoCloseBefore.includes(next)) return { kind: "plain" };

    // An apostrophe: `don't` does not become `don't'`. As upstream, a backtick is not one.
    const isQuote = matched.open === "'" || matched.open === '"';
    if (isQuote && isWordCharAt(wordClassifier, lineContent, column - 1)) return { kind: "plain" };

    const tokens = getTokens();
    if (tokens === undefined || !isAllowedAtCaret(matched, tokens)) return { kind: "plain" };

    return { kind: "autoClose", close: matched.close };
}

export function findSurroundingPair(
    typedChar: string,
    surroundingPairs: readonly CharacterPair[],
): CharacterPair | undefined {
    return surroundingPairs.find((pair) => pair[0] === typedChar);
}
