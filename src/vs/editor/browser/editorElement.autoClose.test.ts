import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import { describe, expect, it } from "vitest";

import { createCursorSelection, createSelection } from "../common/core/iSelection.ts";
import { EncodedTokenizationResult } from "../common/languages.ts";
import { WordTokenizer } from "../common/languages/builtin/wordTokenizer.ts";
import type { IState } from "../common/languages/iState.ts";
import {
    EMPTY_LANGUAGE_CONFIGURATION,
    type IResolvedLanguageConfiguration,
} from "../common/languages/languageConfiguration.ts";
import { TextDocument } from "../common/model/textDocument.ts";
import { DocumentTokenStore } from "../common/tokens/documentTokenStore.ts";
import { EditorViewState } from "../common/viewModel/editorViewState.ts";

import { EditorElement } from "./editorElement.ts";

const TS_LIKE: IResolvedLanguageConfiguration = {
    ...EMPTY_LANGUAGE_CONFIGURATION,
    autoClosingPairs: [
        { open: "{", close: "}", notIn: [] },
        { open: "'", close: "'", notIn: [] },
    ],
    surroundingPairs: [
        ["{", "}"],
        ["'", "'"],
    ],
};

function makeEditor(text: string, selections = [createCursorSelection(0, 0)]) {
    const viewState = new EditorViewState(new TextDocument(text), selections);
    viewState.viewportWidth = 80;
    viewState.viewportHeight = 20;
    const editor = new EditorElement(viewState);
    editor.viewState.languageConfigurationSource = () => TS_LIKE;
    return { editor, viewState };
}

function press(editor: EditorElement, key: string): void {
    editor.dispatchEvent(new TUIKeyboardEvent("keypress", { key }));
}

describe("EditorElement — auto-close on type", () => {
    it("an opening bracket inserts the pair with the cursor inside", () => {
        const { editor, viewState } = makeEditor("");
        press(editor, "{");
        expect(viewState.document.getText()).toBe("{}");
        expect(viewState.selections[0].active).toEqual({ line: 0, character: 1 });
    });

    it("a closing bracket under the cursor is typed over: {} types as {} not {}}", () => {
        const { editor, viewState } = makeEditor("");
        press(editor, "{");
        press(editor, "}");
        expect(viewState.document.getText()).toBe("{}");
        expect(viewState.selections[0].active).toEqual({ line: 0, character: 2 });
    });

    it("an auto-closed pair is typing: its step stays open for an edit without an undo stop before it", () => {
        const { editor } = makeEditor("");
        press(editor, "{");
        expect(editor.undoManager.canJoinStep()).toBe(true);
    });

    it("typeover writes no undo step (nothing to undo)", () => {
        const { editor, viewState } = makeEditor("");
        press(editor, "{");
        press(editor, "}");
        editor.undoManager.undo(viewState);
        expect(viewState.document.getText()).toBe("");
    });

    it("a bracket mid-word types as a plain character", () => {
        const { editor, viewState } = makeEditor("word", [createCursorSelection(0, 2)]);
        press(editor, "{");
        expect(viewState.document.getText()).toBe("wo{rd");
    });

    it("no configuration source — plain typing", () => {
        const { editor, viewState } = makeEditor("");
        editor.viewState.languageConfigurationSource = null;
        press(editor, "{");
        expect(viewState.document.getText()).toBe("{");
    });

    it("source has not loaded the language yet (undefined) — plain typing", () => {
        const { editor, viewState } = makeEditor("");
        editor.viewState.languageConfigurationSource = () => undefined;
        press(editor, "{");
        expect(viewState.document.getText()).toBe("{");
    });

    it("multi-cursor with identical context auto-closes at every cursor", () => {
        const { editor, viewState } = makeEditor("a\nb", [createCursorSelection(0, 1), createCursorSelection(1, 1)]);
        press(editor, "{");
        expect(viewState.document.getText()).toBe("a{}\nb{}");
    });

    it("typeover at only some cursors — a plain character is typed at all", () => {
        // The first cursor is before `}` (would type over), the second is inside text.
        const { editor, viewState } = makeEditor("{}\nab", [createCursorSelection(0, 1), createCursorSelection(1, 1)]);
        press(editor, "}");
        expect(viewState.document.getText()).toBe("{}}\na}b");
    });

    it("cursors matching DIFFERENT pairs fall back to plain typing", () => {
        // `*` after `/*` opens `/**` → ` */`, while `*` in empty space gets its own
        // pair: the closing parts differ, so there is no single decision.
        const { editor, viewState } = makeEditor("/*\nab", [
            createCursorSelection(0, 2),
            // End of line: the pair fires here too, but a different one.
            createCursorSelection(1, 2),
        ]);
        editor.viewState.languageConfigurationSource = () => ({
            ...EMPTY_LANGUAGE_CONFIGURATION,
            autoClosingPairs: [
                { open: "*", close: "X", notIn: [] },
                { open: "/**", close: " */", notIn: [] },
            ],
        });
        press(editor, "*");
        expect(viewState.document.getText()).toBe("/**\nab*");
    });

    it("cursors with diverging context fall back to plain typing", () => {
        // The first cursor is at the end of a line (would insert a pair), the second is mid-word
        // (plain typing): the decisions disagree, so the character is typed as is.
        const { editor, viewState } = makeEditor("a\nword", [createCursorSelection(0, 1), createCursorSelection(1, 2)]);
        press(editor, "{");
        expect(viewState.document.getText()).toBe("a{\nwo{rd");
    });
});

describe("EditorElement — notIn of auto-closing pairs", () => {
    const NOT_IN: IResolvedLanguageConfiguration = {
        ...TS_LIKE,
        autoClosingPairs: [
            { open: "{", close: "}", notIn: [] },
            { open: "'", close: "'", notIn: ["string", "comment"] },
        ],
    };

    /** Everything after the first line is a comment, but only text gets the type: an empty line reads as code. */
    class CommentAfterFirstLineTokenizer extends WordTokenizer {
        private readonly inComment: IState = {
            clone: () => this.inComment,
            equals: (other) => other === this.inComment,
        };

        public override tokenizeEncoded(line: string, hasEOL: boolean, state: IState): EncodedTokenizationResult {
            const isComment = state === this.inComment && line !== "";
            const { tokens } = super.tokenizeEncoded(isComment ? "//" : line, hasEOL, state);
            return new EncodedTokenizationResult(tokens, [], this.inComment);
        }
    }

    function typeInto(
        text: string,
        line: number,
        character: number,
        char: string,
        { tokenizer = new WordTokenizer(), tokenizedLines = 0 } = {},
    ): string {
        const { editor, viewState } = makeEditor(text, [createCursorSelection(line, character)]);
        const store = new DocumentTokenStore(viewState.document, tokenizer);
        viewState.tokenStore = store;
        for (let reached = 0; reached < tokenizedLines; reached++) store.forceTokenization(reached);
        editor.viewState.languageConfigurationSource = () => NOT_IN;
        press(editor, char);
        store.dispose();
        return viewState.document.getText();
    }

    it("the token before the caret decides: the caret right after a string is still in it", () => {
        expect(typeInto('"a" ', 0, 3, "'")).toBe(`"a"' `);
        expect(typeInto('"a" ', 0, 4, "'")).toBe(`"a" ''`);
    });

    it("the neutral character is probed at the caret, not next to it", () => {
        // Before the caret is code; what is typed at the caret goes in front of the comment, so it is code too.
        expect(typeInto("a; // b", 0, 2, "'")).toBe("a;'' // b");
        // A letter between the slashes makes it a division, not a comment.
        expect(typeInto("+/ /", 0, 2, "'")).toBe("+/'' /");
    });

    it("the neutral character decides where the token before the caret is code: an empty line of a comment", () => {
        const options = { tokenizer: new CommentAfterFirstLineTokenizer(), tokenizedLines: 1 };
        expect(typeInto("a\n", 1, 0, "'", options)).toBe("a\n'");
        expect(typeInto("\n", 0, 0, "'", options)).toBe("''\n");
    });

    it("a document without a tokenizer is all code", () => {
        const { editor, viewState } = makeEditor("");
        editor.viewState.languageConfigurationSource = () => NOT_IN;
        press(editor, "'");
        expect(viewState.document.getText()).toBe("''");
    });

    it("a line the tokenizer has not reached closes nothing, the first unreached one does", () => {
        expect(typeInto("a\nb", 1, 1, "{")).toBe("a\nb{");
        expect(typeInto("a\nb", 0, 1, "{")).toBe("a{}\nb");
    });
});

describe("EditorElement — auto-surround of selections", () => {
    it("a bracket with a non-empty selection surrounds it instead of replacing it", () => {
        const { editor, viewState } = makeEditor("const a = 1;", [createSelection(0, 6, 0, 7)]);
        press(editor, "{");
        expect(viewState.document.getText()).toBe("const {a} = 1;");
        expect(viewState.getSelectedText()).toBe("a");
    });

    it("a quote surrounds each of several selections", () => {
        const { editor, viewState } = makeEditor("aa bb", [createSelection(0, 0, 0, 2), createSelection(0, 3, 0, 5)]);
        press(editor, "'");
        expect(viewState.document.getText()).toBe("'aa' 'bb'");
    });

    it("a character outside surroundingPairs replaces the selection with plain typing", () => {
        const { editor, viewState } = makeEditor("aa", [createSelection(0, 0, 0, 2)]);
        press(editor, "x");
        expect(viewState.document.getText()).toBe("x");
    });

    it("mixed selections (empty + non-empty) — plain typing with replacement", () => {
        const { editor, viewState } = makeEditor("aa b", [createSelection(0, 0, 0, 2), createCursorSelection(0, 3)]);
        press(editor, "{");
        expect(viewState.document.getText()).toBe("{ {b");
    });

    it("mixed selections are not auto-closed even when the context allows it", () => {
        // Both participants have "nothing after the cursor" (a space and end of line),
        // so the auto-close decision would be unanimous — but surrounding is not unanimous
        // (only one has a selection), and replacing a selection with a pair is not allowed.
        const { editor, viewState } = makeEditor("aa b", [createSelection(0, 0, 0, 2), createCursorSelection(0, 4)]);
        press(editor, "{");
        expect(viewState.document.getText()).toBe("{ b{");
    });

    it("surround lands in undo as one step", () => {
        const { editor, viewState } = makeEditor("aa", [createSelection(0, 0, 0, 2)]);
        press(editor, "'");
        expect(viewState.document.getText()).toBe("'aa'");
        editor.undoManager.undo(viewState);
        expect(viewState.document.getText()).toBe("aa");
    });
});
