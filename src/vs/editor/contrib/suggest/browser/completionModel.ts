import type { CompletionMatcher } from "@tuidom/elements/completionlist/completionListElement";

import type { FuzzyScorer } from "../../../../base/common/filters.ts";
import {
    anyScore,
    createMatches,
    FuzzyScore,
    fuzzyScore,
    fuzzyScoreGracefulAggressive,
    FuzzyScoreOptions,
} from "../../../../base/common/filters.ts";
import { firstNonWhitespaceIndex } from "../../../../base/common/strings.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";

export interface ICompletionMatcherOptions {
    /** `editor.suggest.filterGraceful`: forgive a typo (`cnosole` finds `console`). */
    readonly filterGraceful: boolean;
    /** `editor.suggest.matchOnWordStartOnly`: the first character must match at a word start. */
    readonly matchOnWordStartOnly: boolean;
}

/** The upstream defaults of `editor.suggest.filterGraceful` and `editor.suggest.matchOnWordStartOnly`. */
export const SUGGEST_FILTER_DEFAULTS: ICompletionMatcherOptions = { filterGraceful: true, matchOnWordStartOnly: true };

/** The two settings now, for a language (`overrideIdentifier`) or without its overrides. */
export function readSuggestFilterOptions(
    configuration: IConfigurationService,
    overrideIdentifier?: string,
): ICompletionMatcherOptions {
    return {
        filterGraceful: configuration.get("editor.suggest.filterGraceful", { overrideIdentifier }),
        matchOnWordStartOnly: configuration.get("editor.suggest.matchOnWordStartOnly", { overrideIdentifier }),
    };
}

/** Upstream `CompletionModel`: past this many candidates the graceful scorer is too slow and is not used. */
const GRACEFUL_CANDIDATE_LIMIT = 2000;

/**
 * The scoring half of upstream `CompletionModel._createCachedState`: an item with a `filterText` must match by it
 * and is scored by it, otherwise by its label. The label highlights are upstream's `createMatches(item.score)`: the
 * match's own positions, or, when the `filterText` differs from the label, `anyScore` over the label. Upstream scores the word from each item's own `editStart`; ours is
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
            const { label, filterText = label } = item;
            const filterLow = filterText.toLowerCase();
            const match = scorer(word, wordLow, wordPos, filterText, filterLow, 0, scoreOptions);
            if (match === undefined) return null;
            // Upstream compares with `compareIgnoreCase` (ASCII folding only); full folding differs on non-ASCII case
            // pairs alone, where both branches highlight the same letters. A different label is rescored by
            // `anyScore` in the hope of highlights, the rank stays the filterText's.
            const labelLow = label.toLowerCase();
            const highlighted = filterLow === labelLow ? match : anyScore(word, wordLow, wordPos, label, labelLow, 0);
            return { score: match[0], highlights: createMatches(highlighted) };
        };
    };
}
