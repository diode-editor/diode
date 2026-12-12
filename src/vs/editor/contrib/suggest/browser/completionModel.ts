import type { CompletionMatcher } from "@tuidom/elements/completionlist/completionListElement";

import type { FuzzyScorer } from "../../../../base/common/filters.ts";
import {
    FuzzyScore,
    fuzzyScore,
    fuzzyScoreGracefulAggressive,
    FuzzyScoreOptions,
} from "../../../../base/common/filters.ts";
import { firstNonWhitespaceIndex } from "../../../../base/common/strings.ts";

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
        const wordPos = firstNonWhitespaceIndex(word);
        if (wordPos === -1) return () => FuzzyScore.Default[0];
        // Reads only `filterText`/`label`: other fields of the item may be lazy getters of the host.
        return (item) => {
            const text = item.filterText ?? item.label;
            const match = scorer(word, wordLow, wordPos, text, text.toLowerCase(), 0, scoreOptions);
            return match === undefined ? null : match[0];
        };
    };
}
