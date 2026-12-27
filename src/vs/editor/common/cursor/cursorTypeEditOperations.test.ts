import { describe, expect, it } from "vitest";

import type {
    ILanguageConfiguration,
    IOnEnterAction,
} from "../../../platform/extensions/common/iLanguageConfiguration.ts";
import { autoIndentFromString, EditorAutoIndentStrategy } from "../config/editorOptions.ts";
import { createRange } from "../core/iRange.ts";
import { resolveLanguageConfiguration } from "../languages/languageConfiguration.ts";
import { TextDocument } from "../model/textDocument.ts";
import { createTextModel } from "../model/textModelAdapter.ts";

import { planEnter } from "./cursorTypeEditOperations.ts";

interface IPlanOptions {
    readonly column?: number;
    readonly insertSpaces?: boolean;
    readonly autoIndent?: EditorAutoIndentStrategy;
    readonly language?: ILanguageConfiguration;
}

/** Enter on a one-line document, by default at its end. */
function plan(line: string, options: IPlanOptions = {}) {
    const { column = line.length, insertSpaces = true, autoIndent = EditorAutoIndentStrategy.Full } = options;
    const language = resolveLanguageConfiguration(options.language ?? {});
    const model = createTextModel(new TextDocument(line), undefined);
    return planEnter({ autoIndent, tabSize: 4, insertSpaces, language }, model, createRange(0, column, 0, column));
}

function byRule(line: string, action: IOnEnterAction, insertSpaces = true) {
    return plan(line, { insertSpaces, language: { onEnterRules: [{ beforeText: "", action }] } });
}

describe("planEnter — indentation of the line", () => {
    it.each([
        ["spaces are carried", "    foo", {}, "\n    "],
        ["tabs are carried", "\t\tfoo", { insertSpaces: false }, "\n\t\t"],
        ["tabs become spaces by the settings", "\t\tfoo", {}, "\n        "],
        ["spaces become tabs by the settings", "      foo", { insertSpaces: false }, "\n\t  "],
        ["a tab after spaces ends at its tab stop", "  \tfoo", {}, "\n    "],
        ["a top-level line has none", "foo", {}, "\n"],
        ["a cursor inside the indent carries only what is before it", "        foo", { column: 3 }, "\n   "],
        ["a cursor at column 0 carries nothing", "    foo", { column: 0 }, "\n"],
    ])("%s", (_name, line, options, text) => {
        expect(plan(line, options)).toMatchObject({ text, cursorLineDelta: 0, cursorColumnDelta: 0 });
    });
});

describe("planEnter — brackets", () => {
    const pascal: ILanguageConfiguration = { brackets: [["begin", "end"]] };

    it("after an opening bracket the indent grows, whitespace between them is ignored", () => {
        expect(plan("    if (x) {").text).toBe("\n        ");
        expect(plan("foo(  ").text).toBe("\n    ");
        expect(plan("\tif {", { insertSpaces: false }).text).toBe("\n\t\t");
    });

    it("between a pair two lines come, the cursor on the inner one", () => {
        expect(plan("    foo() {}", { column: 11 })).toMatchObject({
            text: "\n        \n    ",
            cursorLineDelta: -1,
            cursorColumnDelta: 4,
        });
        expect(plan("{]", { column: 1 }).text).toBe("\n    ");
    });

    it("the pairs are the language's, the default ones only without the section", () => {
        expect(plan("  begin", { language: pascal }).text).toBe("\n    ");
        expect(plan("  {", { language: pascal }).text).toBe("\n  ");
        expect(plan("  {", { language: { brackets: [] } }).text).toBe("\n  ");
        for (const open of ["{", "[", "("]) expect(plan(open).text).toBe("\n    ");
    });
});

describe("planEnter — editor.autoIndent levels", () => {
    const language: ILanguageConfiguration = {
        onEnterRules: [{ beforeText: "rule$", action: { indent: "none", appendText: "!" } }],
        indentationRules: { increaseIndentPattern: "then$", decreaseIndentPattern: "^end" },
    };

    it.each([
        ["none", ["\n", "\n", "\n"]],
        ["keep", ["\n  ", "\n  ", "\n  "]],
        ["brackets", ["\n    ", "\n  ", "\n  "]],
        ["advanced", ["\n    ", "\n  !", "\n  "]],
        ["full", ["\n    ", "\n  !", "\n    "]],
    ] as const)("%s", (setting, expected) => {
        const autoIndent = autoIndentFromString(setting);
        const texts = ["  {", "  rule", "  then"].map((line) => plan(line, { autoIndent, language }).text);
        expect(texts).toEqual(expected);
    });
});

describe("planEnter — onEnterRules", () => {
    it("none keeps the indent and appends the text", () => {
        expect(byRule("  // x", { indent: "none", appendText: "// " }).text).toBe("\n  // ");
    });

    it("a rule wins over the brackets", () => {
        expect(byRule("  foo(", { indent: "none" }).text).toBe("\n  ");
    });

    it("indent adds one level before the appended text", () => {
        expect(byRule("    x", { indent: "indent", appendText: "* " }).text).toBe("\n        * ");
        expect(byRule("\tx", { indent: "indent" }, false).text).toBe("\n\t\t");
    });

    it("indentOutdent makes two lines, the cursor on the inner one; appendText replaces the level", () => {
        expect(byRule("    x", { indent: "indentOutdent" })).toMatchObject({
            text: "\n        \n    ",
            cursorLineDelta: -1,
            cursorColumnDelta: 4,
        });
        expect(byRule("  x", { indent: "indentOutdent", appendText: "-" })).toMatchObject({
            text: "\n  -\n  ",
            cursorColumnDelta: 1,
        });
    });

    it.each([
        ["back to the previous tab stop", "      x", "\n    "],
        ["a whole level from a tab stop", "        x", "\n    "],
        ["nothing to take", "x", "\n"],
    ])("outdent: %s", (_name, line, expected) => {
        expect(byRule(line, { indent: "outdent" }).text).toBe(expected);
    });

    it("outdent takes a tab and puts the appended text after it", () => {
        expect(byRule("\t\tx", { indent: "outdent", appendText: "- " }, false).text).toBe("\n\t- ");
    });

    it("a cursor inside the indent: the rule continues only what is before it", () => {
        const language: ILanguageConfiguration = { onEnterRules: [{ beforeText: "^ *$", action: { indent: "none" } }] };
        expect(plan("      foo", { column: 2, language }).text).toBe("\n  ");
    });

    it("removeText takes characters off the indent, not past its start", () => {
        expect(byRule("     x", { indent: "none", removeText: 1 }).text).toBe("\n    ");
        expect(byRule(" x", { indent: "none", removeText: 5 }).text).toBe("\n");
    });

    it("leading tabs of appendText follow the indent settings", () => {
        expect(byRule("x", { indent: "none", appendText: "\t\ty" }).text).toBe("\n        y");
        expect(byRule("x", { indent: "none", appendText: "\ty" }, false).text).toBe("\n\ty");
        expect(byRule("x", { indent: "none", appendText: "y\tz" }).text).toBe("\ny\tz");
    });
});
