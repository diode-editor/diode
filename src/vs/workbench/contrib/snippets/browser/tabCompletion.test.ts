import { describe, expect, it } from "vitest";

import { nonWhitespacePrefix } from "./tabCompletion.ts";

describe("nonWhitespacePrefix", () => {
    it("is the text left of the caret back to whitespace", () => {
        expect(nonWhitespacePrefix("  a.for x", 7)).toBe("a.for");
        expect(nonWhitespacePrefix("for", 3)).toBe("for");
        expect(nonWhitespacePrefix("a\tfor", 5)).toBe("for");
        expect(nonWhitespacePrefix("for ", 4)).toBe("");
    });

    it("a run of up to 100 characters counts, a longer one is not looked at", () => {
        const hundred = "x".repeat(100);
        expect(nonWhitespacePrefix(` ${hundred}`, 101)).toBe(hundred);
        expect(nonWhitespacePrefix(`x${hundred}`, 101)).toBe("");
    });
});
