import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import { describe, expect, it } from "vitest";

import { encodedResult } from "../../../TestUtils/encodedTokens.ts";
import { UPSTREAM_INDENTATION_RULES } from "../../../TestUtils/indentationRules.ts";
import { EditorAutoIndentStrategy } from "../common/config/editorOptions.ts";
import { createCursorSelection, createSelection, type ISelection } from "../common/core/iSelection.ts";
import type { ITokenizationSupport } from "../common/languages.ts";
import { NULL_STATE } from "../common/languages/iState.ts";
import {
    EMPTY_LANGUAGE_CONFIGURATION,
    type IndentationRule,
    type IResolvedLanguageConfiguration,
} from "../common/languages/languageConfiguration.ts";
import { TextDocument } from "../common/model/textDocument.ts";
import { DocumentTokenStore } from "../common/tokens/documentTokenStore.ts";
import { EditorViewState } from "../common/viewModel/editorViewState.ts";

import { EditorElement } from "./editorElement.ts";

/** The cases of upstream `cursor.test.ts` and `indentation.test.ts` that type a character, and what they imply. */

const LANGUAGE: IResolvedLanguageConfiguration = {
    ...EMPTY_LANGUAGE_CONFIGURATION,
    autoClosingPairs: [{ open: "{", close: "}", notIn: [] }],
    surroundingPairs: [["{", "}"]],
};

const RUBY: IndentationRule = {
    increaseIndentPattern:
        /^\s*((begin|class|def|else|elsif|ensure|for|if|module|rescue|unless|until|when|while)|(.*\sdo\b))\b[^{;]*$/,
    decreaseIndentPattern: /^\s*([}\]]([,)]?\s*(#|$)|\.[a-zA-Z_]\w*\b)|(end|rescue|ensure|else|elsif|when)\b)/,
};

interface IOptions {
    readonly rules?: IndentationRule;
    readonly autoClosingPairs?: IResolvedLanguageConfiguration["autoClosingPairs"];
    readonly insertSpaces?: boolean;
    readonly tabSize?: number;
}

function makeEditor(lines: readonly string[], selections: ISelection[], options: IOptions = {}) {
    const document = new TextDocument(lines.join("\n"));
    const viewState = new EditorViewState(document, selections);
    viewState.viewportWidth = 80;
    viewState.viewportHeight = 20;
    viewState.detectIndentation = false;
    viewState.insertSpaces = options.insertSpaces ?? false;
    viewState.tabSize = options.tabSize ?? 4;
    const editor = new EditorElement(viewState);
    editor.viewState.languageConfigurationSource = () => ({
        ...LANGUAGE,
        autoClosingPairs: options.autoClosingPairs ?? LANGUAGE.autoClosingPairs,
        indentationRules: options.rules ?? UPSTREAM_INDENTATION_RULES,
    });
    return {
        editor,
        viewState,
        lines: () => document.getText().split("\n"),
        cursors: () => viewState.selections.map(({ active }) => [active.line, active.character]),
    };
}

function press(editor: EditorElement, key: string): void {
    editor.dispatchEvent(new TUIKeyboardEvent("keypress", { key }));
}

/** Types at the end of the last line. */
function typeAtEnd(lines: readonly string[], text: string, options?: IOptions) {
    const last = lines.length - 1;
    const made = makeEditor(lines, [createCursorSelection(last, lines[last].length)], options);
    for (const char of text) press(made.editor, char);
    return { lines: made.lines(), cursor: made.cursors()[0] };
}

describe("EditorElement — auto-indent on type, upstream cases", () => {
    it("[api:IndentationRule.decreaseIndentPattern] a closing brace goes a level back", () => {
        expect(typeAtEnd(["if (true) {", "\t"], "}")).toEqual({ lines: ["if (true) {", "}"], cursor: [1, 1] });
    });

    it("Ruby `end` on the line it completes, not before", () => {
        const text = ["class Greeter", "  def initialize(name)", "    @name = name", "    e"];
        const options = { rules: RUBY, insertSpaces: true, tabSize: 2 };
        expect(typeAtEnd(text, "n", options).lines[3]).toBe("    en");
        expect(typeAtEnd(text, "nd", options)).toEqual({ lines: [...text.slice(0, 3), "  end"], cursor: [3, 5] });
    });

    it("a line that already matches keeps the indentation the user gave it", () => {
        const text = ["\tif (true) {", "\t\tconsole.log();", "\t} else if {", "\t\tconsole.log()", "\t}"];
        expect(typeAtEnd(text, "e").lines[4]).toBe("\t}e");
        expect(typeAtEnd(["\tif (true ||", "\t "], ") {").lines[1]).toBe("\t) {}");
        expect(typeAtEnd(["\tif (true ||", "\t )"], " ").lines[1]).toBe("\t ) ");
    });

    it("a commented brace above opens nothing (bug 29972)", () => {
        expect(typeAtEnd(["if (true) {", "\t// {", "\t\t"], "}")).toMatchObject({
            lines: ["if (true) {", "\t// {", "}"],
            cursor: [2, 1],
        });
    });

    it("the indentation stays, the pair is closed as usual (issue #122714)", () => {
        const rules = {
            increaseIndentPattern: /\\begin{(?!document)([^}]*)}(?!.*\\end{\1})/,
            decreaseIndentPattern: /^\s*\\end{(?!document)/,
        };
        expect(typeAtEnd(["\\end"], "{", { rules, tabSize: 1 }).lines).toEqual(["\\end{}"]);
    });

    it("a line that both moves and opens a pair gets both, the cursor inside the pair", () => {
        const rules = { increaseIndentPattern: /\\begin{/, decreaseIndentPattern: /^\s*\\end{/ };
        const { lines, cursor } = typeAtEnd(["\\begin{a}", "    \\end"], "{", { rules, insertSpaces: true });
        expect({ lines, cursor }).toEqual({ lines: ["\\begin{a}", "\\end{}"], cursor: [1, 5] });
    });

    it("[api:IndentationRule.indentNextLinePattern] an Allman brace goes under its `if` (issue #209802)", () => {
        expect(typeAtEnd(["if (true)", "\t"], "{")).toEqual({ lines: ["if (true)", "{}"], cursor: [1, 1] });
    });

    it("an Allman brace stays where the user moved it, or after other text", () => {
        expect(typeAtEnd(["if (true)", "\t\t"], "{").lines[1]).toBe("\t\t{}");
        expect(typeAtEnd(["if (true)", "\tfoo "], "{").lines[1]).toBe("\tfoo {}");
    });

    it("only a character that ends the opening half of a pair goes under its `if`", () => {
        const autoClosingPairs = [{ open: "({", close: "})", notIn: [] }];
        expect(typeAtEnd(["if (true)", "\t"], "(", { autoClosingPairs }).lines[1]).toBe("\t(");
        expect(typeAtEnd(["if (true)", "\t"], "{", { autoClosingPairs }).lines[1]).toBe("{");
    });
});

describe("EditorElement — auto-indent on type", () => {
    it("the text after the cursor stays after it", () => {
        const { editor, lines, cursors } = makeEditor(["{", "\t;"], [createCursorSelection(1, 1)]);
        press(editor, "}");
        expect(lines()).toEqual(["{", "};"]);
        expect(cursors()).toEqual([[1, 1]]);
    });

    it("a cursor inside the leading whitespace: only its part goes", () => {
        const { editor, lines } = makeEditor(["{", "\t\tfoo"], [createCursorSelection(1, 1)]);
        press(editor, "}");
        expect(lines()).toEqual(["{", "}\tfoo"]);
    });

    it("the new indentation follows insertSpaces and tabSize", () => {
        const text = ["\t{", "\t\t"];
        expect(typeAtEnd(text, "}", { insertSpaces: true, tabSize: 2 }).lines[1]).toBe("  }");
        expect(typeAtEnd(text, "}").lines[1]).toBe("\t}");
    });

    it("every cursor moves its own line", () => {
        const text = ["{", "\t", "\t{", "\t\t"];
        const { editor, lines, cursors } = makeEditor(text, [createCursorSelection(1, 1), createCursorSelection(3, 2)]);
        press(editor, "}");
        expect(lines()).toEqual(["{", "}", "\t{", "\t}"]);
        expect(cursors()).toEqual([
            [1, 1],
            [3, 2],
        ]);
    });

    it("a cursor whose line stays keeps all the lines", () => {
        const { editor, lines } = makeEditor(
            ["{", "\t", "a"],
            [createCursorSelection(1, 1), createCursorSelection(2, 1)],
        );
        press(editor, "}");
        expect(lines()).toEqual(["{", "\t}", "a}"]);
    });

    it("a cursor whose line is already in its place keeps all the lines", () => {
        const { editor, lines } = makeEditor(
            ["{", "\t", "{", ""],
            [createCursorSelection(1, 1), createCursorSelection(3, 0)],
        );
        press(editor, "}");
        expect(lines()).toEqual(["{", "\t}", "{", "}"]);
    });

    it("two cursors in one stretch of whitespace type one character", () => {
        const { editor, lines, cursors } = makeEditor(
            ["{", "\t\t"],
            [createCursorSelection(1, 1), createCursorSelection(1, 2)],
        );
        press(editor, "}");
        expect(lines()).toEqual(["{", "}\t"]);
        expect(cursors()).toEqual([[1, 1]]);
    });

    it("a selection is replaced; over several lines the first one moves", () => {
        const { editor, lines, cursors } = makeEditor(["{", "\tfoo", "bar;"], [createSelection(1, 1, 2, 3)]);
        press(editor, "}");
        expect(lines()).toEqual(["{", "};"]);
        expect(cursors()).toEqual([[1, 1]]);
    });

    it("a selection that moves no line is surrounded", () => {
        const { editor, lines } = makeEditor(["\tfoo"], [createSelection(0, 1, 0, 4)]);
        press(editor, "{");
        expect(lines()).toEqual(["\t{foo}"]);
    });

    it("the character and the indentation are one undo step", () => {
        const { editor, viewState, lines, cursors } = makeEditor(["{", "\t"], [createCursorSelection(1, 1)]);
        press(editor, "}");
        editor.undoManager.undo(viewState);
        expect(lines()).toEqual(["{", "\t"]);
        expect(cursors()).toEqual([[1, 1]]);
        editor.undoManager.redo(viewState);
        expect(lines()).toEqual(["{", "}"]);
    });

    it("the edit is typing: its step stays open for an edit without an undo stop before it", () => {
        const { editor } = makeEditor(["{", "\t"], [createCursorSelection(1, 1)]);
        press(editor, "}");
        expect(editor.undoManager.canJoinStep()).toBe(true);
    });

    it("the `type` command goes the same way", () => {
        const { editor, lines } = makeEditor(["{", "\t"], [createCursorSelection(1, 1)]);
        editor.typeText("};");
        expect(lines()).toEqual(["{", "};"]);
    });

    it.each([
        ["advanced", EditorAutoIndentStrategy.Advanced],
        ["brackets", EditorAutoIndentStrategy.Brackets],
        ["keep", EditorAutoIndentStrategy.Keep],
        ["none", EditorAutoIndentStrategy.None],
    ])("editor.autoIndent below full: %s", (_name, level) => {
        const { editor, viewState, lines } = makeEditor(["{", "\t"], [createCursorSelection(1, 1)]);
        viewState.autoIndent = level;
        press(editor, "}");
        expect(lines()).toEqual(["{", "\t}"]);
    });

    it("a read-only editor stays as it is", () => {
        const { editor, viewState, lines } = makeEditor(["{", "\t"], [createCursorSelection(1, 1)]);
        viewState.readOnly = true;
        press(editor, "}");
        expect(lines()).toEqual(["{", "\t"]);
    });

    it("a line not cheap to tokenize keeps its indentation", () => {
        const tokenizer: ITokenizationSupport = {
            getInitialState: () => NULL_STATE,
            tokenizeEncoded: (_line, _hasEOL, state) => encodedResult([[0, 0]], state),
        };
        const { editor, viewState, lines } = makeEditor(["{", "x".repeat(3000), "\t"], [createCursorSelection(2, 1)]);
        const store = new DocumentTokenStore(viewState.document, tokenizer);
        viewState.tokenStore = store;
        press(editor, "}");
        store.dispose();
        expect(lines()[2]).toBe("\t}");
    });
});
