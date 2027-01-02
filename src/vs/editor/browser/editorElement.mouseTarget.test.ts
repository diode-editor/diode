import { Size } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it } from "vitest";

import { simulateMouse } from "../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../TestUtils/TestApp.ts";
import type { IInlineInsertion } from "../common/model/iInlineInsertion.ts";
import { TextDocument } from "../common/model/textDocument.ts";
import { EditorViewState } from "../common/viewModel/editorViewState.ts";

import { EditorElement } from "./editorElement.ts";
import type { EditorMouseLeaveEvent, EditorMouseTarget, IEditorMouseEvent } from "./editorMouseTarget.ts";

/** Drawn as "fooXY bar": the insertion is at cells 3 and 4. */
const HINT: IInlineInsertion = { line: 0, offset: 3, text: "XY" };

function setup(text = "foo bar\n\tend", insertions: readonly IInlineInsertion[] = [HINT]) {
    const viewState = new EditorViewState(new TextDocument(text));
    const editor = new EditorElement(viewState);
    const app = TestApp.createWithContent(editor, new Size(40, 8));
    editor.setInlineInsertions(insertions);
    app.render();
    const events: IEditorMouseEvent[] = [];
    editor.onMouseMove((event) => events.push(event));
    const leaves: EditorMouseLeaveEvent[] = [];
    editor.onMouseLeave((event) => leaves.push(event));
    const gw = editor.gutterWidth;
    const move = (x: number, y = 0, options: Parameters<typeof simulateMouse>[4] = {}): void => {
        simulateMouse(app, "move", gw + x, y, options);
    };
    const targetAt = (x: number, y = 0): EditorMouseTarget => {
        move(x, y);
        return events[events.length - 1].target;
    };
    /** The cell, from the start of the text, the target under (x, y) starts at. */
    const startOf = (x: number, y = 0): { x: number; y: number } | null => {
        const target = targetAt(x, y);
        if (target.type !== "text") throw new Error(`${target.type} at ${String(x)}, ${String(y)}`);
        const cell = editor.getMouseTargetScreenCell(target);
        return cell === null ? null : { x: cell.x - gw, y: cell.y };
    };
    return { app, editor, viewState, events, leaves, gw, move, targetAt, startOf };
}

describe("EditorElement — what the mouse is over (upstream IMouseTarget)", () => {
    it("a character of the text is its position; an insertion is the position it is at", () => {
        const { targetAt } = setup();

        expect(targetAt(2)).toEqual({ type: "text", position: { line: 0, character: 2 } });
        for (const x of [3, 4]) {
            expect(targetAt(x)).toEqual({ type: "text", position: { line: 0, character: 3 }, injectedText: HINT });
        }
        expect(targetAt(5)).toEqual({ type: "text", position: { line: 0, character: 3 } });
        expect(targetAt(8)).toEqual({ type: "text", position: { line: 0, character: 6 } });
    });

    it("every cell of a tab is the tab", () => {
        const { targetAt, startOf } = setup();

        for (const x of [0, 1, 3]) {
            expect(targetAt(x, 1)).toEqual({ type: "text", position: { line: 1, character: 0 } });
            expect(startOf(x, 1)).toEqual({ x: 0, y: 1 });
        }
        expect(targetAt(4, 1)).toEqual({ type: "text", position: { line: 1, character: 1 } });
    });

    it("past the end of a line and below the document there is nothing, the gutter is the gutter", () => {
        const { targetAt } = setup();

        expect(targetAt(9)).toEqual({ type: "empty" });
        expect(targetAt(0, 3)).toEqual({ type: "empty" });
        expect(targetAt(-1)).toEqual({ type: "gutter" });
        expect(targetAt(-1, 3)).toEqual({ type: "gutter" });
    });

    it("an insertion after the end of the line is text at the end", () => {
        const blame: IInlineInsertion = { line: 0, offset: 3, text: "  Ann" };
        const { targetAt, startOf } = setup("foo", [blame]);

        expect(targetAt(7)).toEqual({ type: "text", position: { line: 0, character: 3 }, injectedText: blame });
        expect(startOf(7)).toEqual({ x: 3, y: 0 });
        expect(targetAt(8)).toEqual({ type: "empty" });
    });

    it("a code lens row is a view zone, the rows around it keep their lines", () => {
        const { app, editor, targetAt } = setup();
        editor.setCodeLensZones([{ line: 1, text: "refs", actions: [] }]);
        app.render();

        expect(targetAt(1, 1)).toEqual({ type: "viewZone" });
        expect(targetAt(4, 2)).toEqual({ type: "text", position: { line: 1, character: 1 } });
    });

    it("a wrapped line: the positions of the second row go on from the first", () => {
        const { app, viewState, targetAt, startOf } = setup("a".repeat(50), []);
        viewState.wordWrap = "on";
        app.render();

        const second = targetAt(2, 1);
        expect(second).toMatchObject({ type: "text", position: { line: 0 } });
        expect(startOf(2, 1)).toEqual({ x: 2, y: 1 });
    });

    it("a target starts at its character, an insertion at its first cell", () => {
        const { startOf } = setup();

        expect(startOf(2)).toEqual({ x: 2, y: 0 });
        expect(startOf(4)).toEqual({ x: 3, y: 0 });
        expect(startOf(5)).toEqual({ x: 5, y: 0 });
    });

    it("a start scrolled away: under the gutter it is the first column, above or below the view there is none", () => {
        const { app, editor, viewState, targetAt } = setup("\tx" + "y".repeat(60) + "\n".repeat(30), []);
        const tab = targetAt(0);
        if (tab.type !== "text") throw new Error("not text");

        viewState.scrollLeft = 2;
        app.render();
        expect(editor.getMouseTargetScreenCell(tab)).toEqual({ x: editor.gutterWidth, y: 0 });

        viewState.scrollTop = 1;
        app.render();
        expect(editor.getMouseTargetScreenCell(tab)).toBeNull();
        const below = { type: "text", position: { line: 9, character: 0 } } as const;
        expect(editor.getMouseTargetScreenCell(below)).toBeNull();
        expect(editor.getMouseTargetScreenCell({ ...below, position: { line: 8, character: 0 } })).toMatchObject({
            y: 7,
        });
    });

    it("says which cell of the screen the mouse is at", () => {
        const { events, gw, move } = setup();
        move(2, 1);
        expect(events).toMatchObject([{ screenX: gw + 2, screenY: 1 }]);
    });

    it("says whether Ctrl is held, and is silent while a button is", () => {
        const { events, move } = setup();

        move(1, 0, { ctrlKey: true });
        move(2);
        move(4, 0, { button: "left" });
        expect(events.map((event) => event.ctrlKey)).toEqual([true, false]);
    });

    it("a press of any button is told", () => {
        const { app, editor, gw } = setup();
        let presses = 0;
        editor.onMouseDown(() => presses++);

        for (const button of ["left", "right", "middle"] as const) simulateMouse(app, "press", gw, 0, { button });
        expect(presses).toBe(3);
    });

    it("leaving tells where the mouse went; an editor taken off the frame tells nowhere", () => {
        const { app, editor, leaves, move } = setup();
        move(1);
        // Out of the editor, onto the scrollbar column at its right.
        simulateMouse(app, "move", 39, 1);
        const before = leaves.length;

        app.root.setContent(new EditorElement(new EditorViewState(new TextDocument(""))));
        expect(leaves.slice(before)).toEqual([null]);
    });
});
