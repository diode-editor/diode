import { describe, expect, it } from "vitest";

import { setProperty } from "./jsonEdit.ts";

describe("setProperty", () => {
    it.each([
        ["spaces, as many as in the first indented line", '{\n   "a": 1\n}', '{\n   "a": 1,\n   "b": 2\n}'],
        ["tabs", '{\n\t"a": 1\n}', '{\n\t"a": 1,\n\t"b": 2\n}'],
        ["a line of spaces only is not an indent", '{\n \n  "a": 1\n}', '{\n \n  "a": 1,\n  "b": 2\n}'],
        ["no indented line: 4 spaces", "{\n}", '{\n    "b": 2\n}'],
    ])("a new key follows the file's indentation: %s", (_name, content, expected) => {
        expect(setProperty(content, ["b"], 2)).toBe(expected);
    });

    it("undefined removes the key; comments around it stay", () => {
        expect(setProperty('// c\n{\n  "a": 1,\n  "b": 2 // d\n}', ["a"], undefined)).toBe('// c\n{\n  "b": 2 // d\n}');
    });
});
