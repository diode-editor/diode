import { describe, expect, it } from "vitest";

import { createFoldingRegion } from "../../contrib/folding/iFoldingRegion.ts";
import { createCursorSelection, createSelection } from "../core/iSelection.ts";
import { TextDocument } from "../model/textDocument.ts";

import { type EditorScrollUnit, EditorViewState, type IEditorScrollArgs } from "./editorViewState.ts";

/** 200 lines `line i` in a 20-row viewport: the last scrollTop is 180, a page is 19 rows. */
function stateOf(lineCount = 200, viewportHeight = 20): EditorViewState {
    const text = Array.from({ length: lineCount }, (_, i) => `line ${String(i)}`).join("\n");
    const state = new EditorViewState(new TextDocument(text));
    state.viewportHeight = viewportHeight;
    state.viewportWidth = 40;
    return state;
}

function scroll(
    state: EditorViewState,
    direction: 1 | -1,
    unit: EditorScrollUnit,
    value = 1,
    extra: Partial<IEditorScrollArgs> = {},
): number {
    state.editorScroll({ direction, unit, value, revealCursor: false, select: false, ...extra });
    return state.scrollTop;
}

describe("EditorViewState.editorScroll — units", () => {
    it("wrappedLine moves scrollTop by the value and leaves the cursor", () => {
        const state = stateOf();
        state.selections = [createCursorSelection(5, 2)];
        expect(scroll(state, 1, "wrappedLine", 3)).toBe(3);
        expect(scroll(state, -1, "wrappedLine", 1)).toBe(2);
        expect(state.selections).toEqual([createCursorSelection(5, 2)]);
    });

    it("stops at the first line and at the last scrollTop", () => {
        const state = stateOf();
        expect(scroll(state, -1, "wrappedLine", 5)).toBe(0);
        state.scrollTop = 178;
        expect(scroll(state, 1, "wrappedLine", 5)).toBe(180);
    });

    it("does not scroll a document shorter than the viewport", () => {
        const state = stateOf(5);
        expect(scroll(state, 1, "page")).toBe(0);
        expect(scroll(state, 1, "editor")).toBe(0);
    });

    it("page is the viewport less one row, times the value", () => {
        const state = stateOf();
        expect(scroll(state, 1, "page")).toBe(19);
        expect(scroll(state, 1, "page", 2)).toBe(57);
        expect(scroll(state, -1, "page")).toBe(38);
    });

    it("halfPage is half a page rounded, times the value", () => {
        const state = stateOf();
        expect(scroll(state, 1, "halfPage")).toBe(10);
        expect(scroll(state, 1, "halfPage", 3)).toBe(40);
        expect(scroll(state, -1, "halfPage")).toBe(30);
        // A page of 4 rows: half is 2, not 3.
        expect(scroll(stateOf(200, 5), 1, "halfPage")).toBe(2);
    });

    it("editor goes to the start or the end of the document, whatever the value", () => {
        const state = stateOf();
        state.scrollTop = 50;
        expect(scroll(state, 1, "editor", 1)).toBe(180);
        expect(scroll(state, -1, "editor", 7)).toBe(0);
    });

    it("line counts document lines from the first whole line on screen", () => {
        const state = stateOf();
        state.scrollTop = 10;
        expect(scroll(state, 1, "line", 3)).toBe(13);
        expect(scroll(state, -1, "line", 2)).toBe(11);
        expect(scroll(state, -1, "line", 50)).toBe(0);
        expect(scroll(state, 1, "line", 500)).toBe(180);
    });
});

describe("EditorViewState.editorScroll — wrapped lines and folds", () => {
    /** Line 1 wraps into three rows at width 10: rows 0 | 1 2 3 | 4 | 5 … */
    function wrapped(): EditorViewState {
        const lines = [
            "a",
            "bbbbbbbbb bbbbbbbbb bbbbbbbbb",
            ...Array.from({ length: 20 }, (_, i) => `l${String(i + 2)}`),
        ];
        const state = new EditorViewState(new TextDocument(lines.join("\n")));
        state.viewportWidth = 10;
        state.wordWrap = "on";
        state.viewportHeight = 4;
        return state;
    }

    it("line steps over a wrapped line as one, wrappedLine row by row", () => {
        const state = wrapped();
        expect(scroll(state, 1, "line")).toBe(1);
        expect(scroll(state, 1, "line")).toBe(4);
        state.scrollTop = 1;
        expect(scroll(state, 1, "wrappedLine")).toBe(2);
    });

    it("line counts from the line of the top row when the top cuts a wrapped one, as upstream", () => {
        const state = wrapped();
        state.scrollTop = 2;
        // Row 2 is line 1: one line down is line 2, row 4; one line up is line 0.
        expect(scroll(state, 1, "line")).toBe(4);
        state.scrollTop = 2;
        expect(scroll(state, -1, "line")).toBe(0);
    });

    it("line takes a collapsed fold as one line, both ways", () => {
        const state = stateOf(30, 5);
        state.setFoldingRegions([createFoldingRegion(2, 5)]);
        state.toggleFold(2);
        // Rows: 0 1 2 6 7 … — lines 3..5 are under the fold.
        state.scrollTop = 2;
        expect(scroll(state, 1, "line")).toBe(3);
        expect(state.getVisibleRanges()[0].start.line).toBe(6);
        expect(scroll(state, -1, "line")).toBe(2);
        expect(scroll(state, -1, "line")).toBe(1);
    });

    it("line counts from the line below a view zone at the top", () => {
        const state = stateOf(30, 5);
        // Rows 0..3 lines 0..3, rows 4 and 5 a zone, row 6 line 4.
        state.setViewZones([{ afterLine: 3, size: 2 }]);
        state.scrollTop = 4;
        expect(scroll(state, 1, "line")).toBe(7);
    });

    it("line counts from the anchor of a view zone that fills the screen after the last line", () => {
        const state = stateOf(10, 5);
        // Rows 0..9 are the lines, rows 10..19 a zone after line 9; the last scrollTop is 15, all zone.
        state.setViewZones([{ afterLine: 9, size: 10 }]);
        state.scrollTop = 15;
        expect(scroll(state, -1, "line")).toBe(8);
    });
});

describe("EditorViewState.editorScroll — revealCursor", () => {
    it("without it the cursor stays off screen", () => {
        const state = stateOf();
        scroll(state, 1, "page", 2);
        expect(state.selections).toEqual([createCursorSelection(0, 0)]);
    });

    it("brings a cursor left above the viewport to its first row, keeping the column", () => {
        const state = stateOf();
        state.selections = [createCursorSelection(0, 3)];
        scroll(state, 1, "wrappedLine", 10, { revealCursor: true });
        expect(state.scrollTop).toBe(10);
        expect(state.selections[0].active).toEqual({ line: 10, character: 3 });
        expect(state.selections[0].anchor).toEqual({ line: 10, character: 3 });
    });

    it("brings a cursor left below the viewport to its last row", () => {
        const state = stateOf();
        state.scrollTop = 40;
        state.selections = [createCursorSelection(50, 1)];
        scroll(state, -1, "wrappedLine", 20, { revealCursor: true });
        expect(state.selections[0].active).toEqual({ line: 39, character: 1 });
    });

    it("keeps cursorSurroundingLines between the cursor and the edges, except at the top of the document", () => {
        const state = stateOf();
        state.cursorSurroundingLines = 3;
        scroll(state, 1, "wrappedLine", 10, { revealCursor: true });
        expect(state.primaryCursorLine).toBe(13);
        state.scrollTop = 40;
        state.selections = [createCursorSelection(50, 0)];
        scroll(state, -1, "wrappedLine", 20, { revealCursor: true });
        expect(state.primaryCursorLine).toBe(36);
        state.selections = [createCursorSelection(1, 0)];
        scroll(state, -1, "editor", 1, { revealCursor: true });
        expect(state.primaryCursorLine).toBe(1);
    });

    it("select extends the selection from its anchor", () => {
        const state = stateOf();
        state.selections = [createCursorSelection(2, 0)];
        scroll(state, 1, "wrappedLine", 10, { revealCursor: true, select: true });
        expect(state.selections[0]).toMatchObject({
            anchor: { line: 2, character: 0 },
            active: { line: 10, character: 0 },
        });
    });

    it("leaves only the primary cursor, as upstream, even when it is on screen", () => {
        const state = stateOf();
        state.selections = [createCursorSelection(1, 0), createCursorSelection(4, 0)];
        scroll(state, 1, "wrappedLine", 1, { revealCursor: true });
        expect(state.selections).toEqual([createCursorSelection(1, 0)]);
    });

    it("keeps a selection that is on screen as it is", () => {
        const state = stateOf();
        state.selections = [createSelection(3, 0, 5, 2)];
        scroll(state, 1, "wrappedLine", 2, { revealCursor: true });
        expect(state.selections).toEqual([createSelection(3, 0, 5, 2)]);
    });

    it("keeps the column within the row of a wrapped line", () => {
        const lines = ["a", "bbbbbbbbb bbbbbbbbb bbbbbbbbb", "ccccccc", ...Array.from({ length: 20 }, () => "d")];
        const state = new EditorViewState(new TextDocument(lines.join("\n")));
        state.viewportWidth = 10;
        state.wordWrap = "on";
        state.viewportHeight = 4;
        // Rows 1..3 are line 1; the cursor is two columns into its second row.
        state.selections = [createCursorSelection(1, 12)];
        scroll(state, 1, "wrappedLine", 4, { revealCursor: true });
        expect(state.selections[0].active).toEqual({ line: 2, character: 2 });
    });

    it("lands on the last line when a view zone after it fills the screen", () => {
        const state = stateOf(10, 5);
        state.setViewZones([{ afterLine: 9, size: 10 }]);
        scroll(state, 1, "editor", 1, { revealCursor: true });
        expect(state.scrollTop).toBe(15);
        expect(state.primaryCursorLine).toBe(9);
    });

    it("lands on a document row past a view zone at the edge, not on the line above the viewport", () => {
        const state = stateOf(200, 5);
        // Rows 0..10 are lines 0..10, rows 11 and 12 a zone, row 13 line 11.
        state.setViewZones([{ afterLine: 10, size: 2 }]);
        scroll(state, 1, "wrappedLine", 11, { revealCursor: true });
        expect(state.primaryCursorLine).toBe(11);
    });

    it("lands on a document row above a view zone at the bottom edge", () => {
        const state = stateOf(200, 5);
        state.setViewZones([{ afterLine: 10, size: 2 }]);
        state.scrollTop = 30;
        state.selections = [createCursorSelection(40, 0)];
        // Rows 8..12: lines 8, 9, 10 and the zone.
        scroll(state, -1, "wrappedLine", 22, { revealCursor: true });
        expect(state.primaryCursorLine).toBe(10);
    });
});
