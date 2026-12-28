import { describe, expect, it } from "vitest";

import { encodedResult, tokenMetadata } from "../../../../../TestUtils/encodedTokens.ts";
import { UPSTREAM_INDENTATION_RULES } from "../../../../../TestUtils/indentationRules.ts";
import { createCursorSelection, createSelection, type ISelection } from "../../../common/core/iSelection.ts";
import { StandardTokenType } from "../../../common/encodedTokenAttributes.ts";
import type { ITokenizationSupport } from "../../../common/languages.ts";
import { NULL_STATE } from "../../../common/languages/iState.ts";
import {
    EMPTY_LANGUAGE_CONFIGURATION,
    type IndentationRule,
    type IResolvedLanguageConfiguration,
} from "../../../common/languages/languageConfiguration.ts";
import { TextDocument } from "../../../common/model/textDocument.ts";
import { DocumentTokenStore } from "../../../common/tokens/documentTokenStore.ts";
import { EditorViewState } from "../../../common/viewModel/editorViewState.ts";

import { reindentLines, reindentSelectedLines } from "./indentation.ts";

const LANGUAGE: IResolvedLanguageConfiguration = {
    ...EMPTY_LANGUAGE_CONFIGURATION,
    indentationRules: UPSTREAM_INDENTATION_RULES,
};

function viewOf(lines: readonly string[], insertSpaces = true): EditorViewState {
    const view = new EditorViewState(new TextDocument(lines.join("\n")));
    view.detectIndentation = false;
    view.insertSpaces = insertSpaces;
    view.tabSize = 4;
    return view;
}

function linesOf(view: EditorViewState): string[] {
    return view.document.getText().split("\n");
}

function reindented(
    lines: readonly string[],
    insertSpaces = true,
    rules: IndentationRule = UPSTREAM_INDENTATION_RULES,
) {
    const view = viewOf(lines, insertSpaces);
    reindentLines(view, { ...LANGUAGE, indentationRules: rules });
    return linesOf(view);
}

describe("reindentLines", () => {
    it("blocks nest and close by the rules", () => {
        const lines = ["if (a) {", "b();", "      if (c) {", "d();", "}", "            }", "  e();"];
        expect(reindented(lines)).toEqual([
            "if (a) {",
            "    b();",
            "    if (c) {",
            "        d();",
            "    }",
            "}",
            "e();",
        ]);
    });

    it("levels are tabs without insertSpaces, a matching indentation written otherwise is rewritten", () => {
        expect(reindented(["{", "    a();", "{", "b();", "}", "}"], false)).toEqual([
            "{",
            "\ta();",
            "\t{",
            "\t\tb();",
            "\t}",
            "}",
        ]);
    });

    it("the first line keeps its indentation and is the base", () => {
        expect(reindented(["  a();", "b();"])).toEqual(["  a();", "  b();"]);
        expect(reindented(["\ta();", "b();"])).toEqual(["\ta();", "    b();"]);
    });

    it("[api:IndentationRule.indentNextLinePattern] only the next line is deeper", () => {
        expect(reindented(["if (a)", "b();", "c();"])).toEqual(["if (a)", "    b();", "c();"]);
        expect(reindented(["{", "if (a)", "for (;;)", "b();", "c();", "}"])).toEqual([
            "{",
            "    if (a)",
            "        for (;;)",
            "            b();",
            "    c();",
            "}",
        ]);
    });

    it("[api:IndentationRule.unIndentedLinePattern] such lines move but do not count", () => {
        const rules: IndentationRule = {
            increaseIndentPattern: /\{$/,
            decreaseIndentPattern: /^\s*\}/,
            unIndentedLinePattern: /^\s*#/,
        };
        expect(reindented(["   # {", "{", "# {", "a", "}"], true, rules)).toEqual([
            "   # {",
            "{",
            "    # {",
            "    a",
            "}",
        ]);
        expect(reindented(["# a", "  # b"], true, rules)).toEqual(["# a", "  # b"]);
    });

    it("an indented blank line gets the indentation of the block", () => {
        expect(reindented(["{", "", "a();", "}"])).toEqual(["{", "    ", "    a();", "}"]);
    });

    it("lines inside a multi-line string stay, though nothing has tokenized them yet", () => {
        const view = viewOf(["{", "a = `", "  'text", "      '{", "'`;", "b();", "}"]);
        const tokenizer: ITokenizationSupport = {
            getInitialState: () => NULL_STATE,
            tokenizeEncoded: (line, _hasEOL, state) => {
                const tokenType = line.includes("'") ? StandardTokenType.String : StandardTokenType.Other;
                return encodedResult([[0, tokenMetadata({ tokenType })]], state);
            },
        };
        const store = new DocumentTokenStore(view.document, tokenizer);
        view.tokenStore = store;
        reindentLines(view, LANGUAGE);
        store.dispose();
        expect(linesOf(view)).toEqual(["{", "    a = `", "  'text", "      '{", "'`;", "    b();", "}"]);
    });

    it("nothing to move, no rules, a read-only editor: no undo step", () => {
        expect(reindentLines(viewOf([""]), LANGUAGE)).toBeUndefined();
        expect(reindentLines(viewOf(["{", "    a();", "}"]), LANGUAGE)).toBeUndefined();
        expect(reindentLines(viewOf(["{", "a();", "}"]), EMPTY_LANGUAGE_CONFIGURATION)).toBeUndefined();
        const readOnly = viewOf(["{", "a();", "}"]);
        readOnly.readOnly = true;
        expect(reindentLines(readOnly, LANGUAGE)).toBeUndefined();
        expect(linesOf(readOnly)).toEqual(["{", "a();", "}"]);
    });

    it("the caret stays at its text", () => {
        const view = viewOf(["{", "a();", "}"]);
        view.selections = [createCursorSelection(1, 2)];
        reindentLines(view, LANGUAGE);
        expect(view.selections).toEqual([createCursorSelection(1, 6)]);
    });
});

describe("reindentSelectedLines", () => {
    const BROKEN = ["{", "a();", "{", "b();", "}", "}"];

    function selected(lines: readonly string[], ...selections: ISelection[]): string[] {
        const view = viewOf(lines);
        view.selections = selections;
        reindentSelectedLines(view, LANGUAGE);
        return linesOf(view);
    }

    it("a caret moves its line by the line above", () => {
        expect(selected(BROKEN, createCursorSelection(1, 2))).toEqual(["{", "    a();", "{", "b();", "}", "}"]);
    });

    it("the caret on the first line moves nothing", () => {
        expect(selected(["  a();", "b();"], createCursorSelection(0, 0))).toEqual(["  a();", "b();"]);
    });

    it("a selection from the first line takes it as the base", () => {
        expect(selected(BROKEN, createSelection(0, 0, 1, 1))).toEqual(["{", "    a();", "{", "b();", "}", "}"]);
    });

    it("a last line selected up to column 0 is not included, in either direction", () => {
        const expected = ["{", "    a();", "    {", "b();", "}", "}"];
        expect(selected(BROKEN, createSelection(1, 0, 3, 0))).toEqual(expected);
        expect(selected(BROKEN, createSelection(3, 0, 1, 0))).toEqual(expected);
        expect(selected(BROKEN, createSelection(1, 0, 2, 1))).toEqual(expected);
    });

    it("every selection is moved on its own", () => {
        expect(selected(BROKEN, createCursorSelection(3, 0), createCursorSelection(1, 0))).toEqual([
            "{",
            "    a();",
            "{",
            "    b();",
            "}",
            "}",
        ]);
    });

    it("a line two selections touch follows the upper one, moved by it or not", () => {
        const upper = createSelection(1, 0, 3, 1);
        const expected = ["{", "    a();", "    {", "        b();", "}", "}"];
        expect(selected(BROKEN, createSelection(3, 2, 3, 3), upper)).toEqual(expected);
        const inPlace = ["{", "a();", "{", "        b();", "}", "}"];
        expect(selected(inPlace, upper, createCursorSelection(3, 10))).toEqual(expected);
    });
});
