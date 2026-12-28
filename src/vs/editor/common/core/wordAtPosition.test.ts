import { describe, expect, it } from "vitest";

import { TextDocument } from "../model/textDocument.ts";

import { getWordAtPosition } from "./wordAtPosition.ts";

describe("getWordAtPosition", () => {
    const document = new TextDocument("a\nfont-size: 1px");

    it("the word by the language's pattern; without one, by the default", () => {
        const position = { line: 1, character: 6 };
        expect(getWordAtPosition(document, position, /[\w-]+/)).toEqual({ start: 0, end: 9, word: "font-size" });
        expect(getWordAtPosition(document, position, undefined)).toEqual({ start: 5, end: 9, word: "size" });
    });

    it("off a word there is none", () => {
        expect(getWordAtPosition(document, { line: 1, character: 10 }, /[\w-]+/)).toBeNull();
    });

    it("a line off the text has no word", () => {
        expect(getWordAtPosition(document, { line: 2, character: 0 }, undefined)).toBeNull();
        expect(getWordAtPosition(document, { line: -1, character: 0 }, undefined)).toBeNull();
    });

    it("a column off the line is clamped to it", () => {
        expect(getWordAtPosition(document, { line: 1, character: 99 }, undefined)?.word).toBe("1px");
        expect(getWordAtPosition(document, { line: 1, character: -3 }, undefined)?.word).toBe("font");
    });
});

describe("getWordAtPosition — a line over 1000 characters is searched only around the position", () => {
    const at = (line: string, character: number) => {
        const word = getWordAtPosition(new TextDocument(line), { line: 0, character }, undefined);
        if (word !== null) expect(word.word).toBe(line.slice(word.start, word.end));
        return word === null ? null : [word.start, word.end];
    };

    it("a word near the position is found where it is", () => {
        const line = `${"ab ".repeat(1000)}foo ${"cd ".repeat(1000)}`;
        expect(at(line, 3001)).toEqual([3000, 3003]);
        expect(at(line, 1)).toEqual([0, 2]);
        expect(at(line, line.length)).toBeNull();
    });

    it("a word is cut 500 characters from the position, on either side", () => {
        const line = "x".repeat(1400);
        expect(at(line, 700)).toEqual([200, 1200]);
        expect(at(line, 1400)).toEqual([900, 1400]);
    });

    it("up to 1000 characters the line is searched whole", () => {
        expect(at("x".repeat(1000), 0)).toEqual([0, 1000]);
        expect(at("x".repeat(1001), 0)).toEqual([0, 500]);
    });
});
