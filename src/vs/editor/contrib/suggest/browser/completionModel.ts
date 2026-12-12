import { CharCode } from "../../../../base/common/charCode.ts";
import type { FuzzyScorer } from "../../../../base/common/filters.ts";
import {
    FuzzyScore,
    fuzzyScore,
    fuzzyScoreGracefulAggressive,
    FuzzyScoreOptions,
} from "../../../../base/common/filters.ts";

/** What the matcher reads from an item: nothing else, other fields may be lazy getters of the host. */
export interface ICompletionMatchText {
    readonly label: string;
    readonly filterText?: string;
}

/** Score of an item for the typed word (higher is better), or `null` to filter it out. */
export type CompletionMatcher = (word: string, candidateCount: number) => (item: ICompletionMatchText) => number | null;

export interface ICompletionMatcherOptions {
    /** `editor.suggest.filterGraceful`: forgive a typo (`cnosole` finds `console`). */
    readonly filterGraceful: boolean;
    /** `editor.suggest.matchOnWordStartOnly`: the first character must match at a word start. */
    readonly matchOnWordStartOnly: boolean;
}

/** The upstream defaults of `editor.suggest.filterGraceful` and `editor.suggest.matchOnWordStartOnly`. */
export const SUGGEST_FILTER_DEFAULTS: ICompletionMatcherOptions = { filterGraceful: true, matchOnWordStartOnly: true };

/** Upstream `CompletionModel`: past this many candidates the graceful scorer is too slow and is not used. */
const GRACEFUL_CANDIDATE_LIMIT = 2000;

const SPACE: number = CharCode.Space;
const TAB: number = CharCode.Tab;

/**
 * The scoring half of upstream `CompletionModel._createCachedState`: an item with a `filterText` must match by it
 * and is scored by it, otherwise by its label. Upstream scores the word from each item's own `editStart`; ours is
 * one word per list (the widget's filter), so leading whitespace is skipped over the whole word.
 */
export function createCompletionMatcher(options: ICompletionMatcherOptions): CompletionMatcher {
    const scoreOptions = { ...FuzzyScoreOptions.default, firstMatchCanBeWeak: !options.matchOnWordStartOnly };
    return (word, candidateCount) => {
        const scorer: FuzzyScorer =
            options.filterGraceful && candidateCount <= GRACEFUL_CANDIDATE_LIMIT
                ? fuzzyScoreGracefulAggressive
                : fuzzyScore;
        const wordLow = word.toLowerCase();
        let wordPos = 0;
        while (wordPos < word.length && (word.charCodeAt(wordPos) === SPACE || word.charCodeAt(wordPos) === TAB)) {
            wordPos++;
        }
        if (wordPos === word.length) return () => FuzzyScore.Default[0];
        return (item) => {
            const text = item.filterText ?? item.label;
            const match = scorer(word, wordLow, wordPos, text, text.toLowerCase(), 0, scoreOptions);
            return match === undefined ? null : match[0];
        };
    };
}
