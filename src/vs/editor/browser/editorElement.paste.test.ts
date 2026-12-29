import { Size } from "@tuidom/core/common/geometryPromitives";
import { TUIPasteEvent } from "@tuidom/core/dom/events/tuiPasteEvent";
import { describe, expect, it } from "vitest";

import { TestApp } from "../../../TestUtils/TestApp.ts";
import { createCursorSelection } from "../common/core/iSelection.ts";
import { TextDocument } from "../common/model/textDocument.ts";
import { EditorViewState } from "../common/viewModel/editorViewState.ts";

import { EditorElement } from "./editorElement.ts";

function createEditor(text: string): { app: TestApp; editor: EditorElement } {
    const doc = new TextDocument(text);
    const viewState = new EditorViewState(doc);
    const editor = new EditorElement(viewState);
    const app = TestApp.createWithContent(editor, new Size(40, 6));
    editor.focus();
    return { app, editor };
}

describe("EditorElement — bracketed paste", () => {
    it("inserts a multi-line paste at the cursor in one edit", () => {
        const { editor } = createEditor("ab");
        editor.viewState.selections = [createCursorSelection(0, 1)]; // between a and b

        editor.dispatchEvent(new TUIPasteEvent("X\nY"));

        expect(editor.viewState.document.getText()).toBe("aX\nYb");
    });

    it("a whole line goes in at the cursor too: only the command pastes above the line", () => {
        const { editor } = createEditor("ab");
        editor.viewState.selections = [createCursorSelection(0, 1)];
        editor.dispatchEvent(new TUIPasteEvent("X\n"));
        expect(editor.viewState.document.getText()).toBe("aX\nb");
    });

    it("a pasted block is a single undo step", () => {
        const { editor } = createEditor("");
        editor.viewState.selections = [createCursorSelection(0, 0)];

        editor.dispatchEvent(new TUIPasteEvent("one\ntwo\nthree"));
        expect(editor.viewState.document.getText()).toBe("one\ntwo\nthree");

        editor.undoManager.undo();
        expect(editor.viewState.document.getText()).toBe("");
    });

    it("closes its step, as upstream: an edit without an undo stop before it does not join the paste", () => {
        const { editor } = createEditor("");
        editor.dispatchEvent(new TUIPasteEvent("one"));
        expect(editor.undoManager.canJoinStep()).toBe(false);
    });
});
