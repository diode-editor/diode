import { Size } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it } from "vitest";

import { simulateClick } from "../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../TestUtils/TestApp.ts";
import type { IInlineInsertion } from "../common/model/iInlineInsertion.ts";
import { TextDocument } from "../common/model/textDocument.ts";
import { EditorViewState } from "../common/viewModel/editorViewState.ts";

import { EditorElement } from "./editorElement.ts";

function setup(text: string, insertions: readonly IInlineInsertion[], size = new Size(40, 6)) {
    const viewState = new EditorViewState(new TextDocument(text));
    const editor = new EditorElement(viewState);
    const app = TestApp.createWithContent(editor, size);
    editor.setInlineInsertions(insertions);
    app.render();
    const fired: unknown[] = [];
    editor.onDidDoubleClickInsertion((data) => fired.push(data));
    /** The data under each of the first `count` cells of the text on row `y`. */
    const dataOnRow = (y: number, count: number): unknown[] =>
        Array.from({ length: count }, (_, x) => editor.insertionDataAt(editor.gutterWidth + x, y));
    const doubleClick = (x: number, y: number): void => {
        simulateClick(app, editor.gutterWidth + x, y);
        simulateClick(app, editor.gutterWidth + x, y);
    };
    return { app, viewState, editor, fired, dataOnRow, doubleClick };
}

const none = undefined;

describe("EditorElement — the insertion under a cell", () => {
    it("each cell answers with its own insertion, text and insertions without data with nothing", () => {
        const { dataOnRow } = setup("abcd", [
            { line: 0, offset: 1, text: " " },
            { line: 0, offset: 1, text: "XY", attachedData: "first" },
            { line: 0, offset: 1, text: "Z", attachedData: "second" },
            { line: 0, offset: 3, text: "W", attachedData: "third" },
        ]);
        // "a XYZbcWd", then the empty part of the row.
        expect(dataOnRow(0, 11)).toEqual([
            ...[none, none, "first", "first", "second"],
            ...[none, none, "third", none, none, none],
        ]);
    });

    it("the gutter, the empty part after an insertion ending the line and the rows past the end have none", () => {
        const { editor, dataOnRow } = setup("ab", [
            { line: 0, offset: 0, text: "S", attachedData: "start" },
            { line: 0, offset: 2, text: "E", attachedData: "end" },
        ]);
        expect(dataOnRow(0, 5)).toEqual(["start", none, none, "end", none]);
        expect(editor.insertionDataAt(editor.gutterWidth - 1, 0)).toBeUndefined();
        expect(dataOnRow(1, 5)).toEqual([none, none, none, none, none]);
    });

    it("a wide character of an insertion answers from both its cells", () => {
        const { dataOnRow } = setup("ab", [{ line: 0, offset: 1, text: "世", attachedData: "wide" }]);
        expect(dataOnRow(0, 4)).toEqual([none, "wide", "wide", none]);
    });

    it("follows the vertical and the horizontal scroll", () => {
        const { app, viewState, editor, dataOnRow } = setup(
            Array.from({ length: 20 }, () => "abcdefghij".repeat(6)).join("\n"),
            [{ line: 7, offset: 12, text: "XY", attachedData: "hint" }],
        );
        viewState.scrollTop = 5;
        viewState.scrollLeft = 10;
        app.render();
        expect(dataOnRow(2, 5)).toEqual([none, none, "hint", "hint", none]);
        expect(dataOnRow(1, 5)).toEqual([none, none, none, none, none]);

        // "XY" is scrolled out to the left: the gutter's cells do not answer for what is under them.
        viewState.scrollLeft = 14;
        app.render();
        expect(editor.insertionDataAt(editor.gutterWidth - 1, 2)).toBeUndefined();
    });

    it("under word wrap the insertion is on its own row, one at the row's end is not on the next", () => {
        const { app, viewState, dataOnRow } = setup("abcdefghijklmnopq", [
            { line: 0, offset: 6, text: "XY", attachedData: "boundary" },
            { line: 0, offset: 8, text: "Z", attachedData: "second row" },
        ]);
        viewState.wordWrap = "wordWrapColumn";
        viewState.wordWrapColumn = 8;
        app.render();
        // "abcdefXY" | "ghZijklm" | "nopq"
        const nones = (count: number): unknown[] => Array.from({ length: count }, () => none);
        expect(dataOnRow(0, 12)).toEqual([...nones(6), "boundary", "boundary", ...nones(4)]);
        expect(dataOnRow(1, 10)).toEqual([...nones(2), "second row", ...nones(7)]);
    });

    it("a view zone has none, though its nearest line has", () => {
        const { app, viewState, dataOnRow } = setup("ab\ncd", [
            { line: 0, offset: 0, text: "X", attachedData: "hint" },
            { line: 1, offset: 0, text: "Y", attachedData: "below" },
        ]);
        viewState.setViewZones([{ afterLine: 0, size: 1 }]);
        app.render();
        expect([dataOnRow(0, 1), dataOnRow(1, 1), dataOnRow(2, 1)]).toEqual([["hint"], [none], ["below"]]);
    });
});

describe("EditorElement — double click on an insertion", () => {
    const insertions: readonly IInlineInsertion[] = [
        { line: 0, offset: 3, text: " " },
        { line: 0, offset: 3, text: "XY", attachedData: "hint" },
    ];

    it("with data: goes to the owner, the word next to it stays unselected", () => {
        const { viewState, fired, doubleClick } = setup("foo bar", insertions);
        doubleClick(5, 0);
        expect(fired).toEqual(["hint"]);
        expect(viewState.getSelectedText()).toBe("");
    });

    it.each([
        ["an insertion without data", 3],
        ["the text", 1],
    ])("on %s: selects the word, the owner hears nothing", (_name, x) => {
        const { viewState, fired, doubleClick } = setup("foo bar", insertions);
        doubleClick(x, 0);
        expect(fired).toEqual([]);
        expect(viewState.getSelectedText()).toBe("foo");
    });
});
