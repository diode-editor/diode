import { Size } from "@tuidom/core/common/geometryPromitives";
import { TUIContextMenuEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import { PaddingContainerElement } from "@tuidom/elements/layout/paddingContainerElement";
import { describe, expect, it } from "vitest";

import { simulateClick } from "../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../TestUtils/TestApp.ts";
import { createCursorSelection } from "../common/core/iSelection.ts";
import type { IGlyphMarginClick, IGutterContextMenu } from "../common/model/iGlyphMarginDecoration.ts";
import { TextDocument } from "../common/model/textDocument.ts";
import { EditorViewState } from "../common/viewModel/editorViewState.ts";
import { createFoldingRegion } from "../contrib/folding/iFoldingRegion.ts";

import { EditorElement } from "./editorElement.ts";

// A right click on the gutter (upstream `EditorLineNumberContextMenu` reads `GUTTER_LINE_NUMBERS` and
// `GUTTER_GLYPH_MARGIN`): the line numbers and the glyph lane fire the line's menu, the rest of the gutter opens
// nothing, and the editor's own menu (`editor/context`) never opens there.

const LINES = "describe\n  it a\n  it b\nend";

interface ISetup {
    readonly app: TestApp;
    readonly editor: EditorElement;
    readonly menus: IGutterContextMenu[];
    readonly clicks: IGlyphMarginClick[];
    /** For each right click: whether the editor's menu, listening around the element, would open. */
    readonly editorMenu: boolean[];
}

function setup(text = LINES, size = new Size(30, 8)): ISetup {
    const editor = new EditorElement(new EditorViewState(new TextDocument(text)));
    editor.occurrenceHighlightEnabled = false;
    const app = TestApp.createWithContent(new PaddingContainerElement(editor, { left: 4, top: 1 }), size);
    const menus: IGutterContextMenu[] = [];
    const clicks: IGlyphMarginClick[] = [];
    const editorMenu: boolean[] = [];
    editor.onDidContextMenuGutter((menu) => menus.push(menu));
    editor.onDidClickGlyphMargin((click) => clicks.push(click));
    editor.getParent()?.addEventListener("contextmenu", (event) => {
        editorMenu.push(!event.defaultPrevented);
    });
    app.render();
    return { app, editor, menus, clicks, editorMenu };
}

/** A right click on the editor's own cell (x, y). */
function rightClick({ app, editor }: ISetup, x: number, y: number): void {
    app.render();
    simulateClick(app, editor.globalPosition.x + x, editor.globalPosition.y + y, "right");
}

function menu(
    { editor }: ISetup,
    line: number,
    target: IGutterContextMenu["target"],
    x: number,
    y: number,
): IGutterContextMenu {
    return { line, target, screenX: editor.globalPosition.x + x, screenY: editor.globalPosition.y + y };
}

describe("EditorElement — a right click on the gutter", () => {
    it("on a line number: the line's menu at the click, the editor's own menu stays shut, the cursor stays", () => {
        const s = setup();
        s.editor.viewState.selections = [createCursorSelection(3, 2)];

        // Two columns of padding, then the digit.
        rightClick(s, 2, 1);

        expect(s.menus).toEqual([menu(s, 1, "lineNumbers", 2, 1)]);
        expect(s.editorMenu).toEqual([false]);
        expect(s.editor.viewState.selections).toEqual([createCursorSelection(3, 2)]);
    });

    it("on every column of a wide number", () => {
        const s = setup(Array.from({ length: 120 }, (_, i) => `line ${String(i)}`).join("\n"));
        for (const x of [2, 3, 4]) rightClick(s, x, 0);
        rightClick(s, 5, 0);

        expect(s.menus.map((event) => event.target)).toEqual(["lineNumbers", "lineNumbers", "lineNumbers"]);
    });

    it.each([0, 1])("on padding column %i without a glyph lane: the glyph lane's menu", (x) => {
        const s = setup();

        rightClick(s, x, 2);

        expect(s.menus).toEqual([menu(s, 2, "glyphMargin", x, 2)]);
    });

    it.each([0, 1, 2])("on lane column %i with a glyph: the lane's menu instead of the glyph's click", (x) => {
        const s = setup();
        s.editor.setGlyphMarginDecorations("t", [{ key: "a", line: 1, glyph: "▷", colorToken: "testing.runAction" }]);

        rightClick(s, x, 1);
        rightClick(s, x, 2);
        // The digit is past the lane.
        rightClick(s, 3, 2);

        expect(s.menus).toEqual([
            menu(s, 1, "glyphMargin", x, 1),
            menu(s, 2, "glyphMargin", x, 2),
            menu(s, 2, "lineNumbers", 3, 2),
        ]);
        expect(s.clicks).toEqual([]);
        expect(s.editorMenu).toEqual([false, false, false]);
    });

    it("the markers' column, the folding column and the gaps around it open nothing, the editor's menu neither", () => {
        const s = setup();
        s.editor.decorations = { gutterMarkers: [{ line: 1, char: "+" }] };
        s.editor.viewState.setFoldingRegions([createFoldingRegion(0, 2)]);
        // Padding 2, a digit, the marker, the gap, the chevron, the gap.
        expect(s.editor.gutterWidth).toBe(7);

        for (const x of [3, 4, 5, 6]) rightClick(s, x, 0);

        expect(s.menus).toEqual([]);
        expect(s.editorMenu).toEqual([false, false, false, false]);
        expect(s.editor.viewState.getViewLineCount()).toBe(4);
    });

    it("the text keeps the editor's menu", () => {
        const s = setup();

        rightClick(s, s.editor.gutterWidth, 1);

        expect(s.menus).toEqual([]);
        expect(s.editorMenu).toEqual([true]);
    });

    it("a keyboard context menu stays the editor's", () => {
        const s = setup();

        s.editor.dispatchEvent(
            new TUIContextMenuEvent({
                trigger: "keyboard",
                button: "none",
                screenX: 4,
                screenY: 1,
                localX: 0,
                localY: 0,
            }),
        );

        expect(s.menus).toEqual([]);
        expect(s.editorMenu).toEqual([true]);
    });

    it("a wrapped continuation row is its line's", () => {
        const s = setup(`  it ${"x".repeat(40)}\n  it b`, new Size(24, 6));
        s.editor.viewState.wordWrap = "on";
        s.app.render();

        rightClick(s, 2, 1);
        rightClick(s, 0, 1);

        expect(s.menus).toEqual([menu(s, 0, "lineNumbers", 2, 1), menu(s, 0, "glyphMargin", 0, 1)]);
    });

    it("the rows past the end are the last line's", () => {
        const s = setup();

        rightClick(s, 2, 4);
        rightClick(s, 0, 6);

        expect(s.menus).toEqual([menu(s, 3, "lineNumbers", 2, 4), menu(s, 3, "glyphMargin", 0, 6)]);
    });

    it("a view zone row is no line: nothing opens", () => {
        const s = setup();
        s.editor.viewState.setViewZones([{ afterLine: 1, size: 1 }]);

        rightClick(s, 2, 2);
        rightClick(s, 2, 3);

        expect(s.menus).toEqual([menu(s, 2, "lineNumbers", 2, 3)]);
        expect(s.editorMenu).toEqual([false, false]);
    });

    it("a scrolled editor: the line under the click", () => {
        const s = setup(Array.from({ length: 30 }, (_, i) => `line ${String(i)}`).join("\n"));
        s.editor.viewState.scrollTop = 10;

        rightClick(s, 2, 1);

        expect(s.menus.map((event) => event.line)).toEqual([11]);
    });

    it("focuses the editor, wherever in the gutter", () => {
        for (const x of [0, 2, 4]) {
            const s = setup();
            expect(s.editor.isFocused).toBe(false);
            rightClick(s, x, 1);
            expect(s.editor.isFocused).toBe(true);
        }
    });
});

describe("EditorElement — getGlyphMarginDecorations", () => {
    it("an owner's glyphs by the line they are on now; an owner without glyphs has none", () => {
        const { editor } = setup();
        const glyph = { key: "a", line: 1, glyph: "▷", colorToken: "testing.runAction" };
        editor.setGlyphMarginDecorations("t", [glyph]);
        editor.viewState.document.applyEdits([
            { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, text: "// top\n" },
        ]);

        expect([...editor.getGlyphMarginDecorations("t")]).toEqual([[2, glyph]]);
        expect(editor.getGlyphMarginDecorations("other").size).toBe(0);
    });
});
