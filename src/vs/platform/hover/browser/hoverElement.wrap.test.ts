import { describe, expect, it } from "vitest";

import { HoverElement, wrapIndented } from "./hoverElement.ts";

function linesOf(block: string, width: number): readonly string[] {
    const element = new HoverElement();
    element.setBlocks([block]);
    return element.linesFor(width);
}

describe("HoverElement — wrapping keeps the indent of code", () => {
    it("an indented line keeps its indent, and its continuation lines get it too, within the width", () => {
        expect(linesOf(".p-4 {\n    padding: calc(var(--spacing) * 4);\n}", 20)).toEqual([
            ".p-4 {",
            "    padding:",
            "    calc(var(--spaci",
            "    ng) * 4);",
            "}",
        ]);
    });

    it("an indent as wide as the popup or wider wraps the line as plain text instead of dropping it", () => {
        expect(linesOf("    ab", 4)).toEqual(["ab"]);
        expect(linesOf("      ab", 4)).toEqual(["ab"]);
        expect(linesOf("   ab", 4)).toEqual(["   a", "   b"]);
    });

    it("a tab in the indent goes to the next tab stop of 8, as upstream's pre-wrap", () => {
        expect(linesOf("first\n\tby tab\n  \tmixed\n\t\ttwo", 40)).toEqual([
            "first",
            "        by tab",
            "        mixed",
            "                two",
        ]);
    });
});

describe("wrapIndented — plain lines for the test message view", () => {
    it("each wrapped row is one string, the indent included", () => {
        expect(wrapIndented("    ab cd", 6)).toEqual(["    ab", "    cd"]);
        expect(wrapIndented("ab cd", 2)).toEqual(["ab", "cd"]);
    });
});
