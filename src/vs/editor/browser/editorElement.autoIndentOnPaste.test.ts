import { describe, expect, it } from "vitest";

import { encodedResult, tokenMetadata } from "../../../TestUtils/encodedTokens.ts";
import { EditorAutoIndentStrategy } from "../common/config/editorOptions.ts";
import { createCursorSelection, createSelection, type ISelection } from "../common/core/iSelection.ts";
import { StandardTokenType } from "../common/encodedTokenAttributes.ts";
import type { ITokenizationSupport } from "../common/languages.ts";
import { NULL_STATE } from "../common/languages/iState.ts";
import {
    EMPTY_LANGUAGE_CONFIGURATION,
    IndentAction,
    type IResolvedLanguageConfiguration,
} from "../common/languages/languageConfiguration.ts";
import { TextDocument } from "../common/model/textDocument.ts";
import { DocumentTokenStore } from "../common/tokens/documentTokenStore.ts";
import { EditorViewState } from "../common/viewModel/editorViewState.ts";

import { EditorElement } from "./editorElement.ts";

/** Upstream `test/common/modes/supports/{indentationRules,onEnterRules}.ts`, what the pasted texts can match. */
const JAVASCRIPT: IResolvedLanguageConfiguration = {
    ...EMPTY_LANGUAGE_CONFIGURATION,
    brackets: [
        ["{", "}"],
        ["(", ")"],
    ],
    indentationRules: {
        decreaseIndentPattern: /^((?!.*?\/\*).*\*\/)?\s*[}\])].*$/,
        increaseIndentPattern: /^((?!\/\/).)*(\{([^}"'`]*|(\t|[ ])*\/\/.*)|\([^)"'`]*|\[[^\]"'`]*)$/,
        unIndentedLinePattern:
            /^(\t|[ ])*[ ]\*[^/]*\*\/\s*$|^(\t|[ ])*[ ]\*\/\s*$|^(\t|[ ])*[ ]\*([ ]([^*]|\*(?!\/))*)?$/,
        indentNextLinePattern: /^((.*=>\s*)|((.*[^\w]+|\s*)(if|while|for)\s*\(.*\)\s*))$/,
    },
    onEnterRules: [
        {
            beforeText: /^\s*\/\*\*(?!\/)([^*]|\*(?!\/))*$/,
            action: { indentAction: IndentAction.None, appendText: " * " },
        },
        {
            beforeText: /^(\t|[ ])*[ ]\*([ ]([^*]|\*(?!\/))*)?$/,
            previousLineText: /(?=^(\s*(\/\*\*|\*)).*)(?=(?!(\s*\*\/)))/,
            action: { indentAction: IndentAction.None, appendText: "* " },
        },
        { beforeText: /^(\t|[ ])*[ ]\*\/\s*$/, action: { indentAction: IndentAction.None, removeText: 1 } },
        { beforeText: /^(\t|[ ])*[ ]\*[^/]*\*\/\s*$/, action: { indentAction: IndentAction.None, removeText: 1 } },
    ],
};

interface IOptions {
    readonly language?: IResolvedLanguageConfiguration;
    readonly insertSpaces?: boolean;
    readonly withinString?: boolean;
    /** Quoted text (the quotes included) is a string. */
    readonly tokens?: boolean;
    /** Tokenized before the paste up to this line, the last one by default. */
    readonly tokenizedTo?: number;
}

/** Everything between quotes is a string. */
const QUOTES: ITokenizationSupport = {
    getInitialState: () => NULL_STATE,
    tokenizeEncoded: (line, _hasEOL, state) => {
        const tokens: [number, number][] = [[0, tokenMetadata()]];
        for (const { index, 0: text } of line.matchAll(/"[^"]*"/g)) {
            tokens.push([index, tokenMetadata({ tokenType: StandardTokenType.String })]);
            tokens.push([index + text.length, tokenMetadata()]);
        }
        return encodedResult(tokens, state);
    },
};

function open(lines: readonly string[], selections: ISelection[], options: IOptions = {}) {
    const document = new TextDocument(lines.join("\n"));
    const viewState = new EditorViewState(document, selections);
    viewState.detectIndentation = false;
    viewState.insertSpaces = options.insertSpaces ?? true;
    viewState.tabSize = 4;
    viewState.autoIndentOnPaste = true;
    viewState.autoIndentOnPasteWithinString = options.withinString ?? true;
    viewState.languageConfigurationSource = () => options.language ?? JAVASCRIPT;
    if (options.tokens === true) {
        viewState.tokenStore = new DocumentTokenStore(document, QUOTES);
        viewState.tokenStore.forceTokenization(options.tokenizedTo ?? lines.length - 1);
    }
    const editor = new EditorElement(viewState);
    return { editor, viewState, lines: () => document.getText().split("\n") };
}

/** The lines after `text` is pasted at the selection. */
function pasted(lines: readonly string[], selection: ISelection, text: readonly string[], options?: IOptions) {
    const { editor, viewState, lines: result } = open(lines, [selection], options);
    editor.paste(text.join("\n"), false);
    viewState.tokenStore?.dispose();
    return result();
}

describe("EditorElement — auto-indent on paste, upstream cases", () => {
    const top = createCursorSelection(0, 0);

    it.each([
        ["#119225: a JSDoc", ["/**", " * JSDoc", " */", "function a() {}"]],
        [
            "#167299: a blank first line",
            ["", "export type A =", "\t| B", "\t| C;", "", "export const enum K {", "\tBase,", "\tSelf,", "}"],
        ],
        ["#29753: a header comment", ["/*------", " *  Copyright (c) ", " *  Licensed under ...", " *------*/"]],
    ])("%s stays as it is", (_name, text) => {
        expect(pasted([""], top, text)).toEqual(text);
    });

    it("#29803: one line pasted after other text", () => {
        const lines = ["const linkHandler = new Class(a, b, c,", "    d)"];
        expect(pasted(lines, createCursorSelection(1, 5), [", null"])).toEqual([lines[0], "    d, null)"]);
    });

    it("#29753: a word replaced after a comment", () => {
        const lines = ["class A {", "    /**", "     * used only", "     */", "    private _a: Mapping[];", "}"];
        expect(pasted(lines, createSelection(4, 16, 4, 23), ["Other"])).toEqual([
            ...lines.slice(0, 4),
            "    private _a: Other[];",
            "}",
        ]);
    });

    it("#201420: a comment on the first line", () => {
        const text = ["// comment", "const foo = 42"];
        expect(pasted(["function bar() {", "", "}"], createCursorSelection(1, 0), text)).toEqual([
            "function bar() {",
            "    // comment",
            "    const foo = 42",
            "}",
        ]);
    });
});

describe("EditorElement — auto-indent on paste", () => {
    const BLOCK = ["{", "", "}"];
    const inBlock = createCursorSelection(1, 0);

    it("the first line takes its place, the others keep their shape under it", () => {
        const text = ["if (a) {", "  b();", "", "    c();", "}"];
        expect(pasted(BLOCK, inBlock, text)).toEqual([
            "{",
            "    if (a) {",
            "        b();",
            "      ",
            "          c();",
            "      }",
            "}",
        ]);
    });

    it("a block deeper than its place goes back, not past the line start", () => {
        expect(pasted([""], createCursorSelection(0, 0), ["        a();", "        b();", "    c();"])).toEqual([
            "a();",
            "b();",
            "c();",
        ]);
    });

    it("the indentation follows insertSpaces", () => {
        expect(pasted(BLOCK, inBlock, ["{", "    a();", "}"], { insertSpaces: false })).toEqual([
            "{",
            "\t{",
            "\t\ta();",
            "\t}",
            "}",
        ]);
    });

    it("the first line already in its place: the others move only under a line with a rule", () => {
        const lines = ["{", "    ", "}"];
        const caret = createCursorSelection(1, 4);
        expect(pasted(lines, caret, ["{", "    a();", "}"])).toEqual(["{", "    {", "        a();", "    }", "}"]);
        expect(pasted(lines, caret, ["a();", "b();"])).toEqual(["{", "    a();", "b();", "}"]);
        expect(pasted(["     "], createCursorSelection(0, 5), ["* a", "b"])).toEqual(["* a", "b"]);
        // `unIndentedLinePattern` alone is no rule to follow.
        expect(pasted(["{", "    a();", ""], createCursorSelection(2, 0), ["    * a", "b"])).toEqual([
            "{",
            "    a();",
            "    * a",
            "b",
        ]);
    });

    it("text before the caret: the first line stays, the others go under it", () => {
        expect(pasted(["    a = "], createCursorSelection(0, 8), ["{", "b", "}"])).toEqual([
            "    a = {",
            "        b",
            "        }",
        ]);
    });

    it("blank lines between the first line and the next one do not decide", () => {
        expect(pasted(BLOCK, inBlock, ["{", "", "  ", "a();"])).toEqual(["{", "    {", "", "  ", "        a();", "}"]);
    });

    it("only whitespace is left alone, on one line or on several", () => {
        expect(pasted(BLOCK, inBlock, ["  "])).toEqual(["{", "  ", "}"]);
        expect(pasted(["{", "a();"], createCursorSelection(1, 0), [" ", "  ", " "])).toEqual(["{", " ", "  ", " a();"]);
        expect(pasted(["{b"], createCursorSelection(0, 1), ["", " "])).toEqual(["{", " b"]);
        expect(pasted(["{", ""], createCursorSelection(1, 0), ["", "a", ""])[2]).toBe("    a");
        expect(pasted(["{", ""], createCursorSelection(1, 0), ["", "a"])[2]).toBe("    a");
    });

    it("a line break after other text: the pasted line goes under it", () => {
        expect(pasted(["{"], createCursorSelection(0, 1), ["", "a"])).toEqual(["{", "    a"]);
    });

    it("an empty last line stays empty", () => {
        expect(pasted(BLOCK, inBlock, ["a", "", ""])).toEqual(["{", "    a", "", "", "}"]);
    });

    it("only `unIndentedLinePattern` lines above: they give no indentation, the line stays", () => {
        expect(pasted([" * x", ""], inBlock, ["    a", "b"])).toEqual([" * x", "    a", "    b"]);
        expect(pasted([""], createCursorSelection(0, 0), [" * a", "    b"])).toEqual(["* a", "    b"]);
    });

    it("everything is in its place: no second undo step", () => {
        const lines = ["{", "    ", "}"];
        const { editor, viewState, lines: result } = open(lines, [createCursorSelection(1, 4)]);
        editor.paste("{\n        a();\n    }", false);
        expect(result()).toEqual(["{", "    {", "        a();", "    }", "}"]);
        editor.undoManager.undo(viewState);
        expect(result()).toEqual(lines);
    });

    it("a bracket in a string opens nothing", () => {
        const text = ['x("{", (', "a", 'y = "{"'];
        expect(pasted(["", '"{"', ""], createCursorSelection(2, 0), ["  a", "  b"], { tokens: true })).toEqual([
            "",
            '"{"',
            "a",
            "b",
        ]);
        expect(pasted(BLOCK, inBlock, text, { tokens: true })).toEqual([
            "{",
            '    x("{", (',
            "        a",
            '        y = "{"',
            "}",
        ]);
    });

    it("autoIndentOnPasteWithinString: a paste that starts or ends in a string", () => {
        const options = { tokens: true, withinString: false };
        expect(pasted(BLOCK, inBlock, ['"a"'], options)[1]).toBe('"a"');
        expect(pasted(BLOCK, inBlock, ['"a"'], { tokens: true })[1]).toBe('    "a"');
        expect(pasted(["{", '"b"'], inBlock, ["a", ""], options)).toEqual(["{", "a", '"b"']);
        expect(pasted(["{", '"b"'], inBlock, ["a", ""], { tokens: true })).toEqual(["{", "    a", '    "b"']);
        expect(pasted(BLOCK, inBlock, ['a "b"', "c"], options)).toEqual(["{", '    a "b"', "    c", "}"]);
    });

    it("a place not cheap to tokenize: the text goes in as it is", () => {
        const options = { tokens: true, tokenizedTo: 0 };
        const lines = ["{", "    ;", ""];
        const caret = createCursorSelection(2, 0);
        expect(pasted(lines, caret, ["a", "b"], options).slice(2)).toEqual(["a", "b"]);
        expect(pasted(lines, caret, ["a", "b"], { tokens: true }).slice(2)).toEqual(["    a", "    b"]);
        // The end of a long paste may be in a string, that is not known.
        const long = ["a", "c", '"b'];
        expect(pasted(["{", 'c"'], inBlock, long, { tokens: true, withinString: false })).toEqual([
            "{",
            "    a",
            "    c",
            '    "bc"',
        ]);
    });

    it("the paste and the indentation are two undo steps, the caret stays at its text", () => {
        const { editor, viewState, lines } = open(BLOCK, [inBlock]);
        editor.paste("{\n    a();\n}", false);
        expect(viewState.selections).toEqual([createCursorSelection(3, 5)]);
        editor.undoManager.undo(viewState);
        expect(lines()).toEqual(["{", "{", "    a();", "}", "}"]);
        expect(viewState.selections).toEqual([createCursorSelection(3, 1)]);
        editor.undoManager.undo(viewState);
        expect(lines()).toEqual(BLOCK);
        editor.undoManager.redo(viewState);
        editor.undoManager.redo(viewState);
        expect(lines()).toEqual(["{", "    {", "        a();", "    }", "}"]);
    });

    it("a whole copied line goes above and takes its place", () => {
        const { editor, viewState, lines } = open(["{", "    b();", "}"], [createCursorSelection(1, 0)]);
        editor.paste("a();\n", true);
        expect(lines()).toEqual(["{", "    a();", "    b();", "}"]);
        expect(viewState.selections).toEqual([createCursorSelection(2, 0)]);
    });

    it("a selection made backwards is replaced from its start", () => {
        expect(pasted(["{", "x", "y", "}"], createSelection(2, 1, 1, 0), ["a", "b"])).toEqual([
            "{",
            "    a",
            "    b",
            "}",
        ]);
    });

    it("several carets, a read-only editor, the setting off, no language, no rules, autoIndent below full", () => {
        const after = ["{", "a", "}"];
        const paste = (change: (viewState: EditorViewState) => void) => {
            const { editor, viewState, lines } = open(BLOCK, [inBlock]);
            change(viewState);
            editor.paste("a", false);
            return lines();
        };
        expect(paste((view) => (view.selections = [inBlock, createCursorSelection(2, 1)]))).toEqual(["{", "a", "}a"]);
        expect(paste((view) => (view.readOnly = true))).toEqual(BLOCK);
        expect(paste((view) => (view.autoIndentOnPaste = false))).toEqual(after);
        expect(paste((view) => (view.languageConfigurationSource = () => undefined))).toEqual(after);
        expect(paste((view) => (view.languageConfigurationSource = null))).toEqual(after);
        expect(paste((view) => (view.languageConfigurationSource = () => EMPTY_LANGUAGE_CONFIGURATION))).toEqual(after);
        expect(paste((view) => (view.autoIndent = EditorAutoIndentStrategy.Advanced))).toEqual(after);
    });
});
