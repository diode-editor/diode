import type { CompletionListItem, CompletionMatch } from "@tuidom/elements/completionlist/completionListElement";
import { CompletionListElement } from "@tuidom/elements/completionlist/completionListElement";
import { describe, expect, it } from "vitest";

import type { ICompletionMatcherOptions } from "./completionModel.ts";
import { createCompletionMatcher } from "./completionModel.ts";

/** The upstream defaults of `editor.suggest.filterGraceful` and `editor.suggest.matchOnWordStartOnly`. */
const DEFAULTS: ICompletionMatcherOptions = { filterGraceful: true, matchOnWordStartOnly: true };

/** The list as the popup orders it, with the upstream defaults. */
function filtered(items: readonly CompletionListItem[], word: string): string[] {
    const list = new CompletionListElement();
    list.matcher = createCompletionMatcher(DEFAULTS);
    list.setItems(items);
    list.setFilter(word);
    return list.items.map((item) => item.label);
}

/** Pyrefly's shape: `sortText` is `0.9999.<label>`. */
const OS_ITEMS = ["PathLike", "path", "O_PATH", "fspath", "pardir", "pathsep", "spawnl", "get_exec_path", "PAX"].map(
    (label) => ({ label, sortText: `0.9999.${label}` }),
);

function match(word: string, item: CompletionListItem, candidateCount = 1, options = DEFAULTS): CompletionMatch | null {
    const result = createCompletionMatcher(options)(word, candidateCount)(item);
    // The matcher answers a CompletionMatch for every non-blank word.
    return typeof result === "number" ? { score: result, highlights: [] } : result;
}

const score = (word: string, label: string, candidateCount = 1, options = DEFAULTS): number | null =>
    match(word, { label }, candidateCount, options)?.score ?? null;

/** The highlight ranges as `[start, end)` pairs. */
const highlights = (word: string, item: CompletionListItem, options = DEFAULTS): number[][] | undefined =>
    match(word, item, 1, options)?.highlights.map((range) => [range.start, range.end]);

describe("createCompletionMatcher — upstream suggest order", () => {
    it("`pa` puts word-start matches first, drops mid-word ones, keeps O_PATH at the bottom", () => {
        expect(filtered(OS_ITEMS, "pa")).toEqual([
            "pardir",
            "path",
            "pathsep",
            "PathLike",
            "PAX",
            "O_PATH",
            "get_exec_path",
        ]);
    });

    it("the case of the word lifts the items that match it: `PA` puts PathLike above path", () => {
        expect(filtered(OS_ITEMS, "PA")).toEqual([
            "PAX",
            "PathLike",
            "pardir",
            "path",
            "pathsep",
            "O_PATH",
            "get_exec_path",
        ]);
    });

    it("scores like upstream (the measured `pa` and `PA` values)", () => {
        expect([score("pa", "path"), score("pa", "PathLike"), score("pa", "PAX"), score("pa", "O_PATH")]).toEqual([
            10, 8, 5, -4,
        ]);
        expect([score("PA", "PAX"), score("PA", "path")]).toEqual([9, 6]);
        expect(score("pa", "fspath")).toBeNull();
    });

    it("camelCase: `gEBI` finds getElementById, not getElementsByTagName", () => {
        const items = ["getElementById", "getElementsByTagName", "getElementsByClassName", "gebi"].map((label) => ({
            label,
        }));
        expect(filtered(items, "gEBI")).toEqual(["gebi", "getElementById"]);
    });

    it("word start: `con` skips description and icon, finds WebContext below Context", () => {
        const items = ["console", "const", "Context", "description", "WebContext", "icon"].map((label) => ({ label }));
        expect(filtered(items, "con")).toEqual(["console", "const", "Context", "WebContext"]);
    });

    it("a typo is forgiven up to 2000 candidates, not past them", () => {
        expect(score("cnosole", "console", 2000)).not.toBeNull();
        expect(score("cnosole", "console", 2001)).toBeNull();
    });

    it("filterGraceful off never forgives a typo", () => {
        expect(score("cnosole", "console", 1, { filterGraceful: false, matchOnWordStartOnly: true })).toBeNull();
    });

    it("matchOnWordStartOnly off lets the first character match mid-word", () => {
        expect(score("pa", "fspath", 1, { filterGraceful: true, matchOnWordStartOnly: false })).not.toBeNull();
    });

    it("matchOnWordStartOnly off: `con` finds description below console and Context", () => {
        const list = new CompletionListElement();
        list.matcher = createCompletionMatcher({ filterGraceful: true, matchOnWordStartOnly: false });
        list.setItems(["description", "console", "Context"].map((label) => ({ label })));
        list.setFilter("con");
        expect(list.items.map((item) => item.label)).toEqual(["console", "Context", "description"]);
    });

    it("an item with filterText matches and scores by it, its label is ignored", () => {
        const items = [
            { label: "getTime", filterText: ".getTime" },
            { label: "getDay", filterText: ".zzz" },
        ];
        expect(filtered(items, ".ge")).toEqual(["getTime"]);
    });

    it("matches Cyrillic by word start in any case", () => {
        // "Privet" for "pr".
        expect(
            filtered(
                [{ label: String.fromCodePoint(0x41f, 0x440, 0x438, 0x432, 0x435, 0x442) }],
                String.fromCodePoint(0x43f, 0x440),
            ),
        ).toHaveLength(1);
    });

    it("an empty word keeps every item in sortText, label, kind order", () => {
        const items = [
            { label: "b", sortText: "2" },
            { label: "a", sortText: "2" },
            { label: "c", sortText: "1" },
        ];
        expect(filtered(items, "")).toEqual(["c", "a", "b"]);
    });

    it("a word of whitespace scores every item the same, like no word", () => {
        const match = createCompletionMatcher(DEFAULTS)(" \t", 2);
        expect([match({ label: "x" }), match({ label: "y" })]).toEqual([-100, -100]);
    });

    it("leading whitespace of the word is skipped", () => {
        expect(score(" \tpa", "path")).toBeGreaterThan(0);
        expect(score(" \tpa", "fspath")).toBeNull();
    });
});

describe("createCompletionMatcher — label highlights (upstream createMatches)", () => {
    it("`gEBI` highlights ge, B and I in getElementById", () => {
        expect(highlights("gEBI", { label: "getElementById" })).toEqual([
            [0, 2],
            [10, 11],
            [12, 13],
        ]);
    });

    it("`pa` highlights PA in O_PATH and pa at the start of path", () => {
        expect(highlights("pa", { label: "O_PATH" })).toEqual([[2, 4]]);
        expect(highlights("pa", { label: "path" })).toEqual([[0, 2]]);
    });

    it("a filterText other than the label ranks by itself and highlights by anyScore over the label", () => {
        const item = { label: "getTime", filterText: ".getTime" };
        expect(highlights(".ge", item)).toEqual([[0, 2]]);
        expect(match(".ge", item)?.score).toBe(match(".ge", { label: ".getTime" })?.score);
    });

    it("a filterText equal to the label but for case keeps the match's own highlights", () => {
        // The forgiven typo highlights the whole label; anyScore over the label would not forgive it.
        expect(highlights("gteTime", { label: "getTime", filterText: "GETTIME" })).toEqual([[0, 7]]);
        expect(highlights("gteTime", { label: "getTime", filterText: "_getTime" })).toEqual([
            [1, 2],
            [3, 7],
        ]);
    });

    it("a filterText match whose label anyScore misses is kept, without highlights", () => {
        expect(highlights("zz", { label: "abc", filterText: "zz" })).toEqual([]);
    });

    it("leading whitespace of the word does not shift the highlights", () => {
        expect(highlights(" \tpa", { label: "path" })).toEqual([[0, 2]]);
    });
});
