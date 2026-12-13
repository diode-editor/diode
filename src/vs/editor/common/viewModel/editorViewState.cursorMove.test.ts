import { describe, expect, it } from "vitest";

import { createFoldingRegion } from "../../contrib/folding/iFoldingRegion.ts";
import { createCursorSelection, createSelection, type ISelection } from "../core/iSelection.ts";
import { TextDocument } from "../model/textDocument.ts";

import { EditorViewState, type ICursorMoveArgs } from "./editorViewState.ts";

function stateOf(lines: readonly string[], viewportHeight = 20, viewportWidth = 40): EditorViewState {
    const state = new EditorViewState(new TextDocument(lines.join("\n")));
    state.viewportHeight = viewportHeight;
    state.viewportWidth = viewportWidth;
    return state;
}

function numbered(count: number): string[] {
    return Array.from({ length: count }, (_, i) => `line ${String(i)}`);
}

function move(state: EditorViewState, args: Partial<ICursorMoveArgs> & Pick<ICursorMoveArgs, "to">): ISelection[] {
    state.cursorMove({ value: 1, select: false, ...args });
    return state.selections;
}

function at(line: number, character: number): { line: number; character: number } {
    return { line, character };
}

/** Line 1 wraps into three rows of 10 columns: "aaaaaaaaa " "bbbbbbbbb " "ccccccccc". */
function wrapped(): EditorViewState {
    const state = stateOf(["0123456789", "aaaaaaaaa bbbbbbbbb ccccccccc", "short", "line three"], 10, 10);
    state.wordWrap = "on";
    return state;
}

describe("EditorViewState.cursorMove — up and down", () => {
    it("by line steps over a wrapped line as one, by wrappedLine row by row", () => {
        const state = wrapped();
        state.selections = [createCursorSelection(1, 2)];
        expect(move(state, { to: "down", by: "line" })[0].active).toEqual(at(2, 2));
        state.selections = [createCursorSelection(1, 2)];
        expect(move(state, { to: "down", by: "wrappedLine" })[0].active).toEqual(at(1, 12));
        expect(move(state, { to: "down", by: "wrappedLine" })[0].active).toEqual(at(1, 22));
        expect(move(state, { to: "up", by: "wrappedLine", value: 2 })[0].active).toEqual(at(1, 2));
    });

    it("goes by document lines without a unit, and for a unit that is not vertical", () => {
        const state = wrapped();
        state.selections = [createCursorSelection(0, 3)];
        expect(move(state, { to: "down" })[0].active).toEqual(at(1, 3));
        expect(move(state, { to: "down", by: "character" })[0].active).toEqual(at(2, 3));
        expect(move(state, { to: "up", by: "halfLine" })[0].active).toEqual(at(1, 3));
    });

    it("moves value lines and keeps the sticky column across a short line", () => {
        const state = stateOf(["0123456789", "ab", "0123456789", "0123456789"]);
        state.selections = [createCursorSelection(0, 8)];
        expect(move(state, { to: "down" })[0].active).toEqual(at(1, 2));
        expect(move(state, { to: "down" })[0].active).toEqual(at(2, 8));
        expect(move(state, { to: "up", value: 2 })[0].active).toEqual(at(0, 8));
        // The sticky column carries over rows too.
        state.selections = [createCursorSelection(0, 8)];
        expect(move(state, { to: "down", by: "wrappedLine", value: 3 })[0].active).toEqual(at(3, 8));
    });

    it("stops at the document edges, a negative value goes the other way", () => {
        const state = stateOf(numbered(5));
        state.selections = [createCursorSelection(1, 2)];
        expect(move(state, { to: "up", value: 7 })[0].active).toEqual(at(0, 2));
        expect(move(state, { to: "down", value: 70 })[0].active).toEqual(at(4, 2));
        expect(move(state, { to: "down", value: -2 })[0].active).toEqual(at(2, 2));
        expect(move(state, { to: "down", by: "wrappedLine", value: 9 })[0].active).toEqual(at(4, 2));
        expect(move(state, { to: "down", by: "wrappedLine", value: -1 })[0].active).toEqual(at(3, 2));
        expect(move(state, { to: "up", by: "wrappedLine", value: 9 })[0].active).toEqual(at(0, 2));
    });

    it("at the edge a selection collapses onto its cursor, as upstream", () => {
        const state = stateOf(numbered(5));
        state.selections = [createSelection(1, 0, 0, 3)];
        expect(move(state, { to: "up" })).toEqual([createCursorSelection(0, 3, 3)]);
    });

    it("select extends the selection from its anchor", () => {
        const state = stateOf(numbered(5));
        state.selections = [createCursorSelection(1, 2)];
        expect(move(state, { to: "down", value: 2, select: true })).toEqual([createSelection(1, 2, 3, 2, 2)]);
        expect(move(state, { to: "up", by: "wrappedLine", select: true })).toEqual([createSelection(1, 2, 2, 2, 2)]);
        expect(move(state, { to: "down" })).toEqual([createCursorSelection(3, 2, 2)]);
    });

    it("moves every cursor", () => {
        const state = stateOf(numbered(10));
        state.selections = [createCursorSelection(1, 1), createCursorSelection(5, 3)];
        expect(move(state, { to: "down", value: 2 }).map((sel) => sel.active)).toEqual([at(3, 1), at(7, 3)]);
    });

    it("by foldedLine takes a collapsed fold as one step, by line goes into it and unfolds it", () => {
        const state = stateOf(numbered(10));
        state.setFoldingRegions([createFoldingRegion(2, 5)]);
        state.toggleFold(2);
        state.selections = [createCursorSelection(1, 0)];
        expect(move(state, { to: "down", by: "foldedLine", value: 2 })[0].active).toEqual(at(6, 0));
        expect(move(state, { to: "up", by: "foldedLine" })[0].active).toEqual(at(2, 0));
        expect(state.getCollapsedFolds()).toEqual([2]);
        // A negative count of folded lines goes nowhere, as upstream.
        expect(move(state, { to: "up", by: "foldedLine", value: -1 })[0].active).toEqual(at(2, 0));
        expect(move(state, { to: "down", by: "line" })[0].active).toEqual(at(3, 0));
        expect(state.getCollapsedFolds()).toEqual([]);
    });

    it("by wrappedLine steps over a collapsed fold, its header is one row", () => {
        const state = stateOf(numbered(10));
        state.setFoldingRegions([createFoldingRegion(2, 5)]);
        state.toggleFold(2);
        state.selections = [createCursorSelection(2, 0)];
        expect(move(state, { to: "down", by: "wrappedLine" })[0].active).toEqual(at(6, 0));
        expect(state.getCollapsedFolds()).toEqual([2]);
    });

    it("scrolls to the moved cursor", () => {
        const state = stateOf(numbered(100), 10);
        move(state, { to: "down", value: 50 });
        expect(state.getVisibleRanges()[0].end.line).toBe(50);
    });
});

describe("EditorViewState.cursorMove — left and right", () => {
    it("by character moves value graphemes and crosses to the next and the previous line", () => {
        const state = stateOf(["ab😀cd", "xyz"]);
        state.selections = [createCursorSelection(0, 1)];
        expect(move(state, { to: "right", value: 2 })[0].active).toEqual(at(0, 4));
        expect(move(state, { to: "left", by: "character" })[0].active).toEqual(at(0, 2));
        state.selections = [createCursorSelection(0, 5)];
        expect(move(state, { to: "right" })[0].active).toEqual(at(0, 6));
        expect(move(state, { to: "right" })[0].active).toEqual(at(1, 0));
        expect(move(state, { to: "left" })[0].active).toEqual(at(0, 6));
    });

    it("clips the count to the line, then takes one more step over the edge, as upstream", () => {
        const state = stateOf(["abc", "defgh", "ij"]);
        state.selections = [createCursorSelection(1, 1)];
        expect(move(state, { to: "left", value: 10 })[0].active).toEqual(at(0, 3));
        state.selections = [createCursorSelection(1, 3)];
        expect(move(state, { to: "right", value: 10 })[0].active).toEqual(at(2, 0));
        state.selections = [createCursorSelection(1, 5)];
        expect(move(state, { to: "left", value: 2 })[0].active).toEqual(at(1, 3));
        // A negative value goes the other way.
        state.selections = [createCursorSelection(1, 1)];
        expect(move(state, { to: "left", value: -2 })[0].active).toEqual(at(1, 3));
    });

    it("stays at the start and the end of the document", () => {
        const state = stateOf(["abc"]);
        state.selections = [createCursorSelection(0, 0)];
        expect(move(state, { to: "left" })).toEqual([createCursorSelection(0, 0)]);
        state.selections = [createCursorSelection(0, 3)];
        expect(move(state, { to: "right", value: 4 })).toEqual([createCursorSelection(0, 3)]);
    });

    it("by halfLine moves half the line, rounded, whatever the value", () => {
        const state = stateOf(["0123456789a", "0123456789"]);
        state.selections = [createCursorSelection(0, 0)];
        expect(move(state, { to: "right", by: "halfLine", value: 9 })[0].active).toEqual(at(0, 6));
        state.selections = [createCursorSelection(1, 10)];
        expect(move(state, { to: "left", by: "halfLine" })[0].active).toEqual(at(1, 5));
    });

    it("by halfLine counts the cursor's screen row and clips to it under wrap", () => {
        const state = wrapped();
        state.selections = [createCursorSelection(1, 10)];
        // The row "bbbbbbbbb " is 10 long: half is 5.
        expect(move(state, { to: "right", by: "halfLine" })[0].active).toEqual(at(1, 15));
        state.selections = [createCursorSelection(1, 12)];
        // Clipped to the row start, then one more step back onto the previous row.
        expect(move(state, { to: "left", value: 6 })[0].active).toEqual(at(1, 9));
    });

    it("select extends, the ideal column follows the new position", () => {
        const state = stateOf(["\tabc", "0123456789"]);
        state.selections = [createCursorSelection(0, 0)];
        expect(move(state, { to: "right", value: 2, select: true })).toEqual([createSelection(0, 0, 0, 2, 5)]);
    });
});

describe("EditorViewState.cursorMove — blank lines", () => {
    const lines = ["a", "b", "", "  ", "c", "d", "\t", "e"];

    it("nextBlankLine goes past the blank lines around to the next one, then to the last line", () => {
        const state = stateOf(lines);
        state.selections = [createCursorSelection(0, 1)];
        expect(move(state, { to: "nextBlankLine" })).toEqual([createCursorSelection(2, 0, 0)]);
        expect(move(state, { to: "nextBlankLine", value: 5 })).toEqual([createCursorSelection(6, 0, 0)]);
        expect(move(state, { to: "nextBlankLine" })).toEqual([createCursorSelection(7, 0, 0)]);
        expect(move(state, { to: "nextBlankLine" })).toEqual([createCursorSelection(7, 0, 0)]);
    });

    it("prevBlankLine goes back the same way, to the first line at last", () => {
        const state = stateOf(lines);
        state.selections = [createCursorSelection(7, 1)];
        expect(move(state, { to: "prevBlankLine" })).toEqual([createCursorSelection(6, 0, 0)]);
        expect(move(state, { to: "prevBlankLine" })).toEqual([createCursorSelection(3, 0, 0)]);
        expect(move(state, { to: "prevBlankLine", select: true })).toEqual([createSelection(3, 0, 0, 0, 0)]);
    });

    it("stops at the document edge when the blank lines run up to it", () => {
        const state = stateOf(["", " ", "a", "", "\t"]);
        state.selections = [createCursorSelection(3, 0)];
        expect(move(state, { to: "nextBlankLine" })[0].active).toEqual(at(4, 0));
        state.selections = [createCursorSelection(1, 0)];
        expect(move(state, { to: "prevBlankLine" })[0].active).toEqual(at(0, 0));
    });
});

describe("EditorViewState.cursorMove — within the screen row", () => {
    it("goes to the start, the end, the center and the first and last non-blank of a line", () => {
        const state = stateOf([" abc def   ", "    ", "x"]);
        state.selections = [createCursorSelection(0, 4)];
        expect(move(state, { to: "wrappedLineStart" })[0].active).toEqual(at(0, 0));
        expect(move(state, { to: "wrappedLineEnd" })[0].active).toEqual(at(0, 11));
        expect(move(state, { to: "wrappedLineColumnCenter" })[0].active).toEqual(at(0, 6));
        expect(move(state, { to: "wrappedLineFirstNonWhitespaceCharacter" })[0].active).toEqual(at(0, 1));
        expect(move(state, { to: "wrappedLineLastNonWhitespaceCharacter" })[0].active).toEqual(at(0, 8));
        state.selections = [createCursorSelection(1, 3)];
        expect(move(state, { to: "wrappedLineFirstNonWhitespaceCharacter" })[0].active).toEqual(at(1, 0));
        state.selections = [createCursorSelection(1, 3)];
        expect(move(state, { to: "wrappedLineLastNonWhitespaceCharacter" })[0].active).toEqual(at(1, 0));
    });

    it("keeps to the cursor's row of a wrapped line, the boundary belongs to the next row", () => {
        const state = wrapped();
        state.selections = [createCursorSelection(1, 13)];
        expect(move(state, { to: "wrappedLineStart" })[0].active).toEqual(at(1, 10));
        expect(move(state, { to: "wrappedLineEnd" })[0].active).toEqual(at(1, 19));
        expect(move(state, { to: "wrappedLineColumnCenter" })[0].active).toEqual(at(1, 15));
        expect(move(state, { to: "wrappedLineLastNonWhitespaceCharacter" })[0].active).toEqual(at(1, 19));
        state.selections = [createCursorSelection(1, 25)];
        expect(move(state, { to: "wrappedLineEnd" })[0].active).toEqual(at(1, 29));
        expect(move(state, { to: "wrappedLineFirstNonWhitespaceCharacter" })[0].active).toEqual(at(1, 20));
    });

    it("takes the ideal column from where it lands, not the end of the line", () => {
        const state = stateOf(["abcdef", "0123456789"]);
        state.selections = [createCursorSelection(0, 0)];
        move(state, { to: "wrappedLineEnd" });
        expect(move(state, { to: "down" })[0].active).toEqual(at(1, 6));
    });
});

describe("EditorViewState.cursorMove — viewport", () => {
    function scrolled(): EditorViewState {
        const state = stateOf(numbered(100), 10);
        state.scrollTop = 20;
        state.selections = [createCursorSelection(25, 2), createCursorSelection(40, 1)];
        return state;
    }

    it("viewPortTop, Center and Bottom land on the first non-blank of that line, primary cursor only", () => {
        const state = stateOf(["  top", ...numbered(30)], 10);
        state.selections = [createCursorSelection(5, 2), createCursorSelection(9, 0)];
        expect(move(state, { to: "viewPortTop" })).toEqual([createCursorSelection(0, 2, 2)]);
        expect(move(state, { to: "viewPortBottom" })).toEqual([createCursorSelection(9, 0, 0)]);
        expect(move(state, { to: "viewPortCenter" })).toEqual([createCursorSelection(5, 0, 0)]);
        expect(state.scrollTop).toBe(0);
    });

    it("value counts lines from the top and the bottom edges", () => {
        const state = scrolled();
        expect(move(state, { to: "viewPortTop", value: 3 })[0].active.line).toBe(22);
        expect(move(state, { to: "viewPortBottom", value: 2 })[0].active.line).toBe(28);
        expect(move(state, { to: "viewPortTop", value: 50 })[0].active.line).toBe(29);
        expect(move(state, { to: "viewPortBottom", value: 50 })[0].active.line).toBe(20);
        expect(move(state, { to: "viewPortCenter" })[0].active.line).toBe(25);
        expect(state.scrollTop).toBe(20);
    });

    it("a negative value stays inside the document", () => {
        const state = stateOf(numbered(5), 10);
        expect(move(state, { to: "viewPortTop", value: -3 })[0].active.line).toBe(0);
        expect(move(state, { to: "viewPortBottom", value: -3 })[0].active.line).toBe(4);
    });

    it("keeps off the cursorSurroundingLines margins, so the view does not move", () => {
        const state = scrolled();
        state.cursorSurroundingLines = 2;
        expect(move(state, { to: "viewPortTop" })[0].active.line).toBe(22);
        expect(move(state, { to: "viewPortBottom" })[0].active.line).toBe(27);
        // The center is the middle of the whole viewport, even at the top of the document.
        expect(move(state, { to: "viewPortCenter" })[0].active.line).toBe(25);
        state.scrollTop = 0;
        expect(move(state, { to: "viewPortCenter" })[0].active.line).toBe(5);
        expect(state.scrollTop).toBe(0);
    });

    it("select extends the primary selection", () => {
        const state = scrolled();
        expect(move(state, { to: "viewPortBottom", select: true })).toEqual([createSelection(25, 2, 29, 0, 0)]);
    });

    it("counts whole lines only: a wrapped line cut by the top edge is skipped", () => {
        const state = stateOf(["x", "aaaaaaaaa bbbbbbbbb", "c", "d", "e", "f"], 3, 10);
        state.wordWrap = "on";
        state.scrollTop = 2;
        expect(move(state, { to: "viewPortTop" })[0].active.line).toBe(2);
        // The center takes the cut line as the start, as upstream.
        expect(move(state, { to: "viewPortCenter" })[0].active.line).toBe(2);
    });

    it("viewPortCenter unfolds a collapsed fold it lands in", () => {
        const state = stateOf(numbered(20), 10);
        state.setFoldingRegions([createFoldingRegion(4, 8)]);
        state.toggleFold(4);
        // Rows 0..9 show lines 0..4 and 9..13: the middle of 0..13 is line 7, under the fold.
        expect(move(state, { to: "viewPortCenter" })[0].active.line).toBe(7);
        expect(state.getCollapsedFolds()).toEqual([]);
    });

    it("viewPortIfOutside brings every cursor outside into the viewport and leaves the ones inside", () => {
        const state = stateOf(numbered(100), 10);
        state.scrollTop = 20;
        state.selections = [createCursorSelection(5, 3), createCursorSelection(25, 1), createCursorSelection(60, 2)];
        const moved = move(state, { to: "viewPortIfOutside" });
        expect(moved.map((sel) => sel.active)).toEqual([at(20, 3), at(25, 1), at(29, 2)]);
        expect(state.scrollTop).toBe(20);
    });
});

describe("EditorViewState.cursorMove — counts past the document edge", () => {
    it("left by more characters than lie before the cursor stops at the document start", () => {
        const state = stateOf(["abc", "def"]);
        state.selections = [createCursorSelection(0, 2)];
        expect(move(state, { to: "left", value: 5 })).toEqual([createCursorSelection(0, 0, 0)]);
        state.selections = [createCursorSelection(0, 2)];
        expect(move(state, { to: "left", value: 5, select: true })).toEqual([createSelection(0, 2, 0, 0, 0)]);
    });

    it("right by more characters than lie after the cursor stops at the document end", () => {
        const state = stateOf(["abc", "def"]);
        state.selections = [createCursorSelection(1, 1)];
        expect(move(state, { to: "right", value: 5 })).toEqual([createCursorSelection(1, 3, 3)]);
        state.selections = [createCursorSelection(1, 1)];
        expect(move(state, { to: "right", value: 5, select: true })).toEqual([createSelection(1, 1, 1, 3, 3)]);
    });
});
