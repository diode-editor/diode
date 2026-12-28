import { describe, expect, it } from "vitest";

import {
    commonPrefixLength,
    commonSuffixLength,
    convertSimple2RegExpPattern,
    createRegExp,
    escapeRegExpCharacters,
    getLeadingWhitespace,
    isEmojiImprecise,
    removeAnsiEscapeCodes,
    splitLines,
    startsWithIgnoreCase,
    truncateMiddle,
} from "./strings.ts";

describe("startsWithIgnoreCase", () => {
    it("matches a prefix in any case", () => {
        expect(startsWithIgnoreCase("PathLike", "pAT")).toBe(true);
        // Cyrillic: "Privet" starts with "pr".
        expect(
            startsWithIgnoreCase(
                String.fromCodePoint(0x41f, 0x440, 0x438, 0x432, 0x435, 0x442),
                String.fromCodePoint(0x43f, 0x440),
            ),
        ).toBe(true);
        expect(startsWithIgnoreCase("anything", "")).toBe(true);
    });

    it("rejects a candidate that differs or is longer than the string", () => {
        expect(startsWithIgnoreCase("path", "pb")).toBe(false);
        expect(startsWithIgnoreCase("pa", "pat")).toBe(false);
    });
});

describe("convertSimple2RegExpPattern", () => {
    it("escapes regex specials and whitespace, turns * into .*", () => {
        expect(convertSimple2RegExpPattern("a-\\{}+?|^$.,[]()# \tb*c")).toBe(
            "a\\-\\\\\\{\\}\\+\\?\\|\\^\\$\\.\\,\\[\\]\\(\\)\\#\\ \\\tb.*c",
        );
    });

    it("replaces every special and every *, not only the first", () => {
        expect(convertSimple2RegExpPattern("..**")).toBe("\\.\\..*.*");
    });
});

describe("isEmojiImprecise", () => {
    it.each([
        [0x1f1e6, 0x1f1ff],
        [8986, 8987],
        [9200, 9200],
        [9203, 9203],
        [9728, 10175],
        [11088, 11088],
        [11093, 11093],
        [127744, 128591],
        [128640, 128764],
        [128992, 129008],
        [129280, 129535],
        [129648, 129782],
    ])("%i..%i are emoji, their neighbours are not", (from, to) => {
        expect(isEmojiImprecise(from)).toBe(true);
        expect(isEmojiImprecise(to)).toBe(true);
        expect(isEmojiImprecise(from - 1)).toBe(false);
        expect(isEmojiImprecise(to + 1)).toBe(false);
    });
});

describe("commonPrefixLength", () => {
    it("counts the length of the common prefix", () => {
        expect(commonPrefixLength("hello", "help")).toBe(3);
    });

    it("no common prefix gives 0", () => {
        expect(commonPrefixLength("abc", "xyz")).toBe(0);
    });

    it("one string is a prefix of the other", () => {
        expect(commonPrefixLength("ab", "abcd")).toBe(2);
    });

    it("an empty string gives 0", () => {
        expect(commonPrefixLength("", "abc")).toBe(0);
    });

    it("equal strings give the whole length", () => {
        expect(commonPrefixLength("abc", "abc")).toBe(3);
    });
});

describe("commonSuffixLength", () => {
    it("counts the length of the common suffix", () => {
        expect(commonSuffixLength("running", "walking")).toBe(3);
    });

    it("no common suffix gives 0", () => {
        expect(commonSuffixLength("abc", "xyz")).toBe(0);
    });

    it("one string is a suffix of the other", () => {
        expect(commonSuffixLength("cd", "abcd")).toBe(2);
    });

    it("an empty string gives 0", () => {
        expect(commonSuffixLength("", "abc")).toBe(0);
    });

    it("equal strings give the whole length", () => {
        expect(commonSuffixLength("abc", "abc")).toBe(3);
    });
});

describe("splitLines", () => {
    it("splits on all three kinds of line break", () => {
        expect(splitLines("a\nb\r\nc\rd")).toEqual(["a", "b", "c", "d"]);
    });

    it("a string without line breaks gives one element", () => {
        expect(splitLines("abc")).toEqual(["abc"]);
    });

    it("a trailing line break gives an empty last element", () => {
        expect(splitLines("a\n")).toEqual(["a", ""]);
    });

    it("an empty string gives one empty element", () => {
        expect(splitLines("")).toEqual([""]);
    });
});

describe("truncateMiddle", () => {
    it("keeps a value that fits", () => {
        expect(truncateMiddle("abcdef", 6)).toBe("abcdef");
    });

    it("keeps the start and the end of a longer one around the ellipsis, within the length", () => {
        expect(truncateMiddle("abcdefghij", 7)).toBe("abc…hij");
        expect(truncateMiddle("abcdefghij", 6)).toBe("ab…hij");
    });
});

describe("removeAnsiEscapeCodes", () => {
    it("drops colors, a link's OSC and a charset switch, keeps the text", () => {
        expect(removeAnsiEscapeCodes("\x1b[31mred\x1b[0m \x1b[1;32mbold\x1b[39m")).toBe("red bold");
        expect(removeAnsiEscapeCodes("\x1b]8;;http://x\x07link\x1b]8;;\x07")).toBe("link");
        expect(removeAnsiEscapeCodes("\x1b(Bplain\x9b2Kend")).toBe("plainend");
    });

    it("leaves a text without sequences alone", () => {
        expect(removeAnsiEscapeCodes("expected 2 to be 3")).toBe("expected 2 to be 3");
    });
});

describe("getLeadingWhitespace", () => {
    it.each([
        ["    foo", "    "],
        ["\t  foo\tbar", "\t  "],
        ["foo", ""],
        ["   ", "   "],
        ["", ""],
    ])("%j → %j", (line, expected) => {
        expect(getLeadingWhitespace(line)).toBe(expected);
    });
});

describe("createRegExp", () => {
    it("ignores case; `global` finds every match", () => {
        expect("a.b A.B".match(createRegExp("a.b", true, { global: true }))).toEqual(["a.b", "A.B"]);
        expect(createRegExp("a", true).flags).toBe("i");
    });

    it("a plain string matches only itself", () => {
        expect(createRegExp("a.b", false).test("axb")).toBe(false);
        expect(createRegExp("a.b", true).test("axb")).toBe(true);
    });
});

describe("escapeRegExpCharacters", () => {
    it("escapes every special and nothing else", () => {
        expect(escapeRegExpCharacters("a{}*+?|^$.[]()\\-<{")).toBe("a\\{\\}\\*\\+\\?\\|\\^\\$\\.\\[\\]\\(\\)\\\\-<\\{");
    });
});
