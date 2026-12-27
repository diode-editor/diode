import { describe, expect, it } from "vitest";

import { encodedResult } from "../../../../TestUtils/encodedTokens.ts";
import { createCursorSelection, createSelection, type ISelection } from "../core/iSelection.ts";
import type { ITokenizationSupport } from "../languages.ts";
import { WordTokenizer } from "../languages/builtin/wordTokenizer.ts";
import { NULL_STATE } from "../languages/iState.ts";
import {
    EMPTY_LANGUAGE_CONFIGURATION,
    type IndentationRule,
    type IResolvedLanguageConfiguration,
} from "../languages/languageConfiguration.ts";
import { TextDocument } from "../model/textDocument.ts";
import { DocumentTokenStore } from "../tokens/documentTokenStore.ts";

import { EditorViewState } from "./editorViewState.ts";

/** The rules and the cases of upstream `editor/test/browser/controller/cursor.test.ts`, "Enter honors …". */

const RULES: IndentationRule = {
    decreaseIndentPattern: /^\s*((?!\S.*\/[*]).*[*]\/\s*)?[})\]]|^\s*(case\b.*|default):\s*(\/\/.*|\/[*].*[*]\/\s*)?$/,
    increaseIndentPattern:
        /^((?!\/\/).)*(\{[^}"'`]*|\([^)"']*|\[[^\]"']*|^\s*(\{\}|\(\)|\[\]|(case\b.*|default):))\s*(\/\/.*|\/[*].*[*]\/\s*)?$/,
    indentNextLinePattern: /^\s*(for|while|if|else)\b(?!.*[;{}]\s*(\/\/.*|\/[*].*[*]\/\s*)?$)/,
    unIndentedLinePattern:
        /^(?!.*([;{}]|\S:)\s*(\/\/.*|\/[*].*[*]\/\s*)?$)(?!.*(\{[^}"']*|\([^)"']*|\[[^\]"']*|^\s*(\{\}|\(\)|\[\]|(case\b.*|default):))\s*(\/\/.*|\/[*].*[*]\/\s*)?$)(?!^\s*((?!\S.*\/[*]).*[*]\/\s*)?[})\]]|^\s*(case\b.*|default):\s*(\/\/.*|\/[*].*[*]\/\s*)?$)(?!^\s*(for|while|if|else)\b(?!.*[;{}]\s*(\/\/.*|\/[*].*[*]\/\s*)?$))/,
};

function languageWith(indentationRules: IndentationRule): IResolvedLanguageConfiguration {
    return { ...EMPTY_LANGUAGE_CONFIGURATION, indentationRules };
}

interface IOptions {
    readonly insertSpaces?: boolean;
    readonly tabSize?: number;
}

/** Enter at each 0-based position (or selection) in turn; the text and the last cursor after them. */
function enter(
    lines: readonly string[],
    at: readonly (readonly [number, number] | ISelection)[],
    options: IOptions = {},
) {
    const document = new TextDocument(lines.join("\n"));
    const view = new EditorViewState(document, []);
    view.detectIndentation = false;
    view.insertSpaces = options.insertSpaces ?? false;
    view.tabSize = options.tabSize ?? 4;
    for (const place of at) {
        view.selections = ["anchor" in place ? place : createCursorSelection(place[0], place[1])];
        view.insertNewLine(languageWith(RULES));
    }
    const { line, character } = view.selections[0].active;
    return { lines: document.getText().split("\n"), cursor: [line, character] };
}

describe("EditorViewState.insertNewLine — indentationRules, upstream cases", () => {
    it("[api:IndentationRule.increaseIndentPattern] the next line is a level deeper", () => {
        const { lines, cursor } = enter(
            ["if (true) {", "\tif (true) {"],
            [
                [0, 11],
                [2, 12],
            ],
        );
        expect(lines).toEqual(["if (true) {", "\t", "\tif (true) {", "\t\t"]);
        expect(cursor).toEqual([3, 2]);
    });

    it("tabSize and insertSpaces shape the level", () => {
        const at = [
            [0, 11],
            [2, 12],
        ] as const;
        expect(enter(["if (true) {", "\tif (true) {"], at, { insertSpaces: true }).cursor).toEqual([3, 8]);
        expect(enter(["if (true) {", "    if (true) {"], [[1, 15]]).lines[2]).toBe("\t\t");
    });

    it("[api:IndentationRule.unIndentedLinePattern] such a line does not count, the one above does", () => {
        expect(enter(["if (true) {", "\t\t\treturn true"], [[1, 14]]).cursor).toEqual([2, 1]);
    });

    it("[api:IndentationRule.indentNextLinePattern] only the next line is deeper", () => {
        const text = ["if (true)", "\treturn true;", "if (true)", "\t\t\t\treturn true"];
        expect(enter(text, [[1, 13]]).cursor).toEqual([2, 0]);
        expect(
            enter(text, [
                [1, 13],
                [4, 15],
            ]).cursor,
        ).toEqual([5, 1]);
        expect(enter(["if (true)", "\tif (true)"], [[1, 10]]).cursor).toEqual([2, 2]);
    });

    it("[api:IndentationRule.decreaseIndentPattern] what moves down is a level back", () => {
        const { lines } = enter(["if (true) {", "\tfoo();}"], [[1, 7]]);
        expect(lines).toEqual(["if (true) {", "\tfoo();", "}"]);
    });

    it("an intentional indent stays", () => {
        expect(
            enter(["if (true) {", "\tif (true) {", "return true;", "}}"], [[2, 12]], { insertSpaces: true }).cursor,
        ).toEqual([3, 0]);
        const text = ["\tif (true) {", "\t\tswitch(true) {", "\t\t\tcase true:", "\t\t\t\tbreak;", "\t\t}", "\t}"];
        expect(enter(text, [[4, 3]]).cursor).toEqual([5, 2]);
    });

    it("a selection is replaced, the text after it moves down", () => {
        const text = ["if (true) {", "\tif (true) {", "\t\treturn true;", "\t}a}"];
        const { lines, cursor } = enter(text, [createSelection(3, 2, 3, 3)]);
        expect(lines.slice(3)).toEqual(["\t}", "}"]);
        expect(cursor).toEqual([4, 0]);

        const spread = ["function baz() {", "\tvar x = 1;", "\t\t\t\t\t\t\treturn x;", "}"];
        const across = enter(spread, [createSelection(2, 7, 1, 11)]);
        expect(across.lines[2]).toBe("\treturn x;");
        expect(across.cursor).toEqual([2, 1]);
    });

    it("the middle of a line: the text after the cursor moves down whole", () => {
        const text = ["if (true) {", "\tif (true) {", "\t\treturn true;", "\t}a}"];
        const inText = enter(text, [[2, 8]]);
        expect(inText.lines[3]).toBe("\t\t true;");
        expect(inText.cursor).toEqual([3, 2]);
        const beforeText = enter(text, [[2, 2]]);
        expect(beforeText.lines[3]).toBe("\t\treturn true;");
        expect(beforeText.cursor).toEqual([3, 2]);
    });

    it("a cursor in the leading whitespace keeps its column, the text its indent", () => {
        const tabs = ["if (true) {", "\tif (true) {", "\t\treturn true;", "\t}a}"];
        const first = enter(tabs, [[2, 1]]);
        expect(first.lines[3]).toBe("\t\treturn true;");
        expect(first.cursor).toEqual([3, 1]);
        expect(enter(tabs, [[2, 0]]).cursor).toEqual([3, 0]);

        const mixed = ["\tif (true) {", "\t\tif (true) {", "\t    \treturn true;", "\t\t}a}"];
        const second = enter(mixed, [[2, 3]]);
        expect(second.lines[3]).toBe("\t\t\treturn true;");
        expect(second.cursor).toEqual([3, 2]);

        const spaces = ["if (true) {", "  if (true) {", "\t  return true;", "}a}"];
        const third = enter(spaces, [[2, 2]], { insertSpaces: true, tabSize: 2 });
        expect(third.lines[3]).toBe("    return true;");
        expect(third.cursor).toEqual([3, 3]);
    });

    it("on a blank line the whitespace after the cursor goes", () => {
        const { lines, cursor } = enter(["{", "\t\t  "], [[1, 1]]);
        expect(lines).toEqual(["{", "\t", "\t"]);
        expect(cursor).toEqual([2, 1]);
    });

    it("every cursor of one line breaks it (issue #111128)", () => {
        const document = new TextDocument("    let a, b, c;");
        const view = new EditorViewState(document, [createCursorSelection(0, 10), createCursorSelection(0, 13)]);
        view.detectIndentation = false;
        view.insertSpaces = false;
        view.insertNewLine(languageWith(RULES));
        expect(document.getText()).toBe("    let a,\n\t b,\n\t c;");
    });

    it("two cursors in one stretch of whitespace make one line break", () => {
        const document = new TextDocument("{\n    foo");
        const view = new EditorViewState(document, [createCursorSelection(1, 1), createCursorSelection(1, 3)]);
        view.detectIndentation = false;
        view.insertSpaces = true;
        view.insertNewLine(languageWith(RULES));
        expect(document.getText()).toBe("{\n \n    foo");
        expect(view.selections.map((sel) => sel.active)).toEqual([{ line: 2, character: 1 }]);
    });

    it("a cursor in the indent and one right before the text both break the line", () => {
        const document = new TextDocument("    foo");
        const view = new EditorViewState(document, [createCursorSelection(0, 1), createCursorSelection(0, 4)]);
        view.detectIndentation = false;
        view.insertSpaces = true;
        view.insertNewLine(languageWith(RULES));
        expect(document.lineCount).toBe(3);
        expect(view.selections).toHaveLength(2);
    });

    it("a cursor right before the text keeps its visible column when the rules indent deeper", () => {
        const { lines, cursor } = enter(["if (true) {", "foo"], [[1, 0]], { insertSpaces: true });
        expect({ lines, cursor }).toEqual({ lines: ["if (true) {", "", "    foo"], cursor: [2, 0] });
    });

    it("two cursors at the two ends of a word both break the line", () => {
        const document = new TextDocument("a  b");
        const view = new EditorViewState(document, [createCursorSelection(0, 1), createCursorSelection(0, 3)]);
        view.detectIndentation = false;
        view.insertNewLine({ ...EMPTY_LANGUAGE_CONFIGURATION });
        expect(document.getText()).toBe("a\n  \nb");
    });
});

describe("EditorViewState.insertNewLine — tokens", () => {
    const wordTokenizer = new WordTokenizer();
    const rules: IndentationRule = { increaseIndentPattern: /\{[^}]*$/, decreaseIndentPattern: /^\s*\}/ };
    const language: IResolvedLanguageConfiguration = {
        ...languageWith(rules),
        brackets: [["{", "}"]],
        colorizedBracketPairs: [["<", ">"]],
    };

    function enterAtEnd(text: string, config: IResolvedLanguageConfiguration): string {
        const document = new TextDocument(text);
        const view = new EditorViewState(document, [createCursorSelection(0, text.length)]);
        view.detectIndentation = false;
        const store = new DocumentTokenStore(document, wordTokenizer);
        view.tokenStore = store;
        view.insertNewLine(config);
        store.dispose();
        return document.getLineContent(1);
    }

    it("a bracket inside a string does not indent, in code it does", () => {
        expect(enterAtEnd('foo("a {b")', language)).toBe("");
        expect(enterAtEnd("foo(a {b", language)).toBe("\t");
    });

    it("colorized pairs are cut out of strings too, other text stays", () => {
        const arrow: IndentationRule = { increaseIndentPattern: /=>"$/, decreaseIndentPattern: /^x/ };
        expect(enterAtEnd('"=>"', { ...language, indentationRules: arrow })).toBe("");
        const plain = { ...language, indentationRules: arrow, colorizedBracketPairs: [] };
        expect(enterAtEnd('"=>"', plain)).toBe("\t");
    });

    it("a word bracket is cut out only as a whole word, in any case", () => {
        const word: IResolvedLanguageConfiguration = {
            ...languageWith({ increaseIndentPattern: /begin/i, decreaseIndentPattern: /^x/ }),
            brackets: [["begin", "end"]],
        };
        expect(enterAtEnd('"a BEGIN b"', word)).toBe("");
        expect(enterAtEnd('"beginning"', word)).toBe("\t");
        expect(enterAtEnd('"abegin"', word)).toBe("\t");
    });

    it("a bracket of a word and a sign needs no word around it", () => {
        const mixed: IResolvedLanguageConfiguration = {
            ...languageWith({ increaseIndentPattern: /if/, decreaseIndentPattern: /^x/ }),
            brackets: [
                ["#if", "#fi"],
                ["if:", "fi:"],
            ],
        };
        expect(enterAtEnd('"#if"', mixed)).toBe("");
        expect(enterAtEnd('"if:"', mixed)).toBe("");
        expect(enterAtEnd('"if"', mixed)).toBe("\t");
    });

    it("a line not cheap to tokenize only keeps its indentation", () => {
        const tokenizer: ITokenizationSupport = {
            getInitialState: () => NULL_STATE,
            tokenizeEncoded: (_line, _hasEOL, state) => encodedResult([[0, 0]], state),
        };
        const long = "x".repeat(3000);
        const document = new TextDocument(`${long}\n  {`);
        const view = new EditorViewState(document, [createCursorSelection(1, 3)]);
        view.detectIndentation = false;
        view.insertSpaces = true;
        const store = new DocumentTokenStore(document, tokenizer);
        view.tokenStore = store;
        view.insertNewLine(language);
        store.dispose();
        expect(document.getLineContent(2)).toBe("  ");
    });
});
