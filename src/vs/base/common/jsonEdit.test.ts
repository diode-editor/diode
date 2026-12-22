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

    it("a list written into a one-line file keeps its indentation when it is written again", () => {
        const list = [{ path: "a" }, { path: "b" }];
        const once = setProperty('{ "folders": [] }', ["folders"], list);
        expect(once).toContain('\n        {\n            "path": "a"\n        },');
        expect(setProperty(once, ["folders"], list)).toBe(once);
        expect(setProperty(setProperty(once, ["folders"], [list[0]]), ["folders"], list)).toBe(once);
    });

    it("the most frequent step wins, the smaller one of equally frequent", () => {
        const body = '{\n     // aside\n  "a": {\n    "x": 1\n  }\n}';
        expect(setProperty(body, ["b"], 2)).toBe('{\n     // aside\n  "a": {\n    "x": 1\n  },\n  "b": 2\n}');
        const nested = '{\n  // aside\n    "a": {\n        "x": 1\n    }\n}';
        expect(setProperty(nested, ["b"], { y: 2 })).toContain('\n    "b": {\n        "y": 2\n    }');
        // Steps 4 and 2, once each, the larger one first.
        expect(setProperty('{\n    "a": 1,\n  "b": 2 }', ["c"], 3)).toContain('\n  "c": 3');
    });

    it("undefined removes the key; comments around it stay", () => {
        expect(setProperty('// c\n{\n  "a": 1,\n  "b": 2 // d\n}', ["a"], undefined)).toBe('// c\n{\n  "b": 2 // d\n}');
    });
});
