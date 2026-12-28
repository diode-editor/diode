import { describe, expect, it } from "vitest";

import { getMapForWordSeparators } from "./wordCharacterClassifier.ts";
import { findWordRangeAt, isWordCharAt, USUAL_WORD_CLASSIFIER } from "./wordClassification.ts";

describe("isWordCharAt", () => {
    it("word characters only: not a separator, not whitespace, not a line boundary", () => {
        const text = "a. \tя";
        const words = [-1, 0, 1, 2, 3, 4, 5].filter((offset) => isWordCharAt(USUAL_WORD_CLASSIFIER, text, offset));
        expect(words).toEqual([0, 4]);
    });

    it("goes by the given separators; whitespace separates whatever they are", () => {
        const classifier = getMapForWordSeparators("a", []);
        expect([0, 1, 2].map((offset) => isWordCharAt(classifier, "a. ", offset))).toEqual([false, true, false]);
    });
});

describe("findWordRangeAt", () => {
    it("finds the word under the cursor and right after its end", () => {
        expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, "foo bar", 1)).toEqual({ start: 0, end: 3 });
        expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, "foo bar", 3)).toEqual({ start: 0, end: 3 });
        expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, "foo bar", 4)).toEqual({ start: 4, end: 7 });
    });

    it("no word on whitespace or punctuation", () => {
        expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, " foo", 0)).toBeNull();
        expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, "a..b", 2)).toBeNull();
        expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, "", 0)).toBeNull();
    });

    describe("position outside the line", () => {
        it("past the line end — the word at the end, no crash", () => {
            expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, "foo", 4)).toEqual({ start: 0, end: 3 });
            expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, "foo", 999)).toEqual({ start: 0, end: 3 });
        });

        it("past the line end with no word at the end — null, no crash", () => {
            expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, "foo ", 42)).toBeNull();
            expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, "", 7)).toBeNull();
        });

        it("a negative position reads as the line start", () => {
            expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, "foo bar", -1)).toEqual({ start: 0, end: 3 });
            expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, " foo", -5)).toBeNull();
        });

        it("a fractional position truncates to an integer column", () => {
            expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, "foo bar", 3.9)).toEqual({ start: 0, end: 3 });
        });

        it("NaN finds no word and does not crash", () => {
            expect(findWordRangeAt(USUAL_WORD_CLASSIFIER, "foo", Number.NaN)).toBeNull();
        });
    });
});
