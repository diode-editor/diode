import { packRgb } from "@tuidom/core/common/colorUtils";
import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { StyleFlags } from "@tuidom/core/common/styleFlags";
import { TUIMouseEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";
import { describe, expect, it } from "vitest";

import { simulateMouse } from "../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../TestUtils/TestApp.ts";
import { createRange } from "../common/core/iRange.ts";
import type { IInlineInsertion } from "../common/model/iInlineInsertion.ts";
import { TextDocument } from "../common/model/textDocument.ts";
import { EditorViewState } from "../common/viewModel/editorViewState.ts";

import { EditorElement } from "./editorElement.ts";

const HINT_FG = packRgb(1, 2, 3);
const ACTIVE_FG = packRgb(9, 8, 7);

const LINK: IInlineInsertion = { line: 0, offset: 3, text: "XY", fg: HINT_FG, attachedData: "link", isLink: true };
const PLAIN: IInlineInsertion = { line: 0, offset: 3, text: "Z", fg: HINT_FG, attachedData: "plain" };
/** On the frame "fooXYZ bar". */
const ON_LINK = 3;
const ON_PLAIN = 5;
const ON_TEXT = 1;

function setup(text = "foo bar", insertions: readonly IInlineInsertion[] = [LINK, PLAIN]) {
    const viewState = new EditorViewState(new TextDocument(text));
    const editor = new EditorElement(viewState);
    editor.occurrenceHighlightEnabled = false;
    editor.setStyleVars({ "editorLink.activeForeground": ACTIVE_FG });
    const app = TestApp.createWithContent(editor, new Size(40, 6));
    editor.setInlineInsertions(insertions);
    app.render();
    const gw = editor.gutterWidth;
    const mouse = (
        action: MouseToken["action"],
        x: number,
        { y = 0, ctrlKey = false }: { y?: number; ctrlKey?: boolean } = {},
    ): void => {
        simulateMouse(app, action, gw + x, y, { ctrlKey });
    };
    /** The columns of row 0 the frame draws so. */
    const columns = (matches: (x: number) => boolean): number[] => {
        app.render();
        return Array.from({ length: 12 }, (_, x) => x).filter((x) => matches(gw + x));
    };
    const underlined = (): number[] =>
        columns((x) => (app.app.screen.getCell(new Point(x, 0)).style & StyleFlags.Underline) !== 0);
    const active = (): number[] => columns((x) => app.backend.getFgAt(new Point(x, 0)) === ACTIVE_FG);
    const hovered: unknown[] = [];
    editor.onDidHoverInsertion((data) => hovered.push(data));
    const clicked: unknown[] = [];
    editor.onDidClickLinkInsertion((data) => clicked.push(data));
    const caret = (): number => viewState.selections[0].active.character;
    return { app, editor, viewState, mouse, underlined, active, hovered, clicked, caret };
}

describe("EditorElement — a link insertion under the pointer", () => {
    it("is underlined in its own color, with Ctrl in the link color with the hand; leaving it takes all back", () => {
        const { app, mouse, underlined, active } = setup();
        expect(underlined()).toEqual([]);

        mouse("move", ON_LINK);
        expect(underlined()).toEqual([3, 4]);
        expect(active()).toEqual([]);
        expect(app.backend.pointerShape).toBe("default");

        mouse("move", ON_LINK, { ctrlKey: true });
        expect(underlined()).toEqual([3, 4]);
        expect(active()).toEqual([3, 4]);
        expect(app.backend.pointerShape).toBe("pointer");

        mouse("move", ON_LINK);
        expect(active()).toEqual([]);
        expect(app.backend.pointerShape).toBe("default");

        mouse("move", ON_TEXT, { ctrlKey: true });
        expect(underlined()).toEqual([]);
        expect(active()).toEqual([]);
        expect(app.backend.pointerShape).toBe("default");
    });

    it("an insertion that is not a link looks the same", () => {
        const { app, mouse, underlined, active } = setup();
        mouse("move", ON_PLAIN, { ctrlKey: true });
        expect(underlined()).toEqual([]);
        expect(active()).toEqual([]);
        expect(app.backend.pointerShape).toBe("default");
    });

    it("the owner hears what came under the pointer once, whatever Ctrl does, and that it left", () => {
        const { mouse, hovered } = setup();
        mouse("move", ON_LINK);
        mouse("move", ON_LINK + 1);
        mouse("move", ON_LINK + 1, { ctrlKey: true });
        expect(hovered).toEqual(["link"]);
        mouse("move", ON_PLAIN);
        mouse("move", ON_TEXT);
        mouse("move", ON_TEXT + 1);
        expect(hovered).toEqual(["link", "plain", undefined]);
    });

    it("the pointer leaving the editor takes the underline away", () => {
        const { editor, mouse, underlined, hovered } = setup();
        mouse("move", ON_LINK, { ctrlKey: true });
        editor.dispatchEvent(
            new TUIMouseEvent("mouseleave", { button: "none", screenX: 0, screenY: 0, localX: 0, localY: 0 }),
        );
        expect(underlined()).toEqual([]);
        expect(hovered).toEqual(["link", undefined]);
        expect(editor.pointerShape).toBeNull();
    });

    it("a new set without it takes the underline away; the same data keeps it, and may become a link", () => {
        const { editor, mouse, underlined } = setup();
        mouse("move", ON_PLAIN, { ctrlKey: true });
        editor.setInlineInsertions([LINK, { ...PLAIN, isLink: true }]);
        expect(underlined()).toEqual([5]);
        expect(editor.pointerShape).toBe("pointer");

        editor.setInlineInsertions([LINK, { ...PLAIN, attachedData: "another", isLink: true }]);
        expect(underlined()).toEqual([]);
        expect(editor.pointerShape).toBeNull();
    });

    it("scrolled away from a still pointer, it is not underlined when it is back", () => {
        const { app, viewState, mouse, underlined, hovered } = setup(`foo bar${"\nrow".repeat(20)}`);
        mouse("move", ON_LINK);
        viewState.scrollTop = 1;
        app.render();
        expect(hovered).toEqual(["link", undefined]);
        viewState.scrollTop = 0;
        expect(underlined()).toEqual([]);
    });

    it("a scroll that leaves it under the still pointer keeps the underline", () => {
        const { viewState, mouse, underlined, hovered } = setup(`foo bar${" baz".repeat(20)}`);
        mouse("move", ON_LINK);
        expect(underlined()).toEqual([3, 4]);
        viewState.scrollLeft = 1;
        expect(underlined()).toEqual([2, 3]);
        expect(hovered).toEqual(["link"]);
    });

    it("a selection dragged over it does not light it up", () => {
        const { mouse, underlined, viewState } = setup();
        mouse("press", ON_TEXT);
        mouse("move", ON_LINK);
        expect(underlined()).toEqual([]);
        mouse("move", 8);
        mouse("release", 8);
        expect(viewState.getSelectedText()).toBe("oo b");
        mouse("move", ON_LINK);
        expect(underlined()).toEqual([3, 4]);
    });

    it("drawn inside a document link, only the insertion is active", () => {
        const { editor, mouse, active } = setup();
        editor.setDocumentLinks([createRange(0, 0, 0, 7)]);
        mouse("move", ON_LINK, { ctrlKey: true });
        expect(active()).toEqual([3, 4]);
        mouse("move", ON_TEXT, { ctrlKey: true });
        expect(active()).toContain(ON_TEXT);
    });
});

describe("EditorElement — Ctrl+click on a link insertion", () => {
    it("goes to the owner on the release, the caret stays", () => {
        const { mouse, clicked, caret } = setup();
        mouse("press", ON_LINK, { ctrlKey: true });
        expect(clicked).toEqual([]);
        // Ctrl may be let go first: only the press decides.
        mouse("release", ON_LINK + 1);
        expect(clicked).toEqual(["link"]);
        expect(caret()).toBe(0);
        mouse("release", ON_LINK);
        expect(clicked).toEqual(["link"]);
    });

    it("released elsewhere, or once the insertion is replaced, does nothing", () => {
        const { editor, mouse, clicked } = setup();
        mouse("press", ON_LINK, { ctrlKey: true });
        mouse("release", ON_TEXT, { ctrlKey: true });
        mouse("press", ON_LINK, { ctrlKey: true });
        editor.setInlineInsertions([{ ...LINK, attachedData: "another" }]);
        mouse("release", ON_LINK, { ctrlKey: true });
        expect(clicked).toEqual([]);
    });

    it("a press the pointer left the editor with is forgotten", () => {
        const { editor, mouse, clicked } = setup();
        mouse("press", ON_LINK, { ctrlKey: true });
        editor.dispatchEvent(
            new TUIMouseEvent("mouseleave", { button: "none", screenX: 0, screenY: 0, localX: 0, localY: 0 }),
        );
        mouse("release", ON_LINK, { ctrlKey: true });
        expect(clicked).toEqual([]);
    });

    it("without Ctrl, or on an insertion that is not a link, it is a plain click", () => {
        const { mouse, clicked, caret } = setup();
        mouse("press", ON_LINK);
        mouse("release", ON_LINK, { ctrlKey: true });
        expect(caret()).toBe(3);
        mouse("press", ON_TEXT);
        mouse("release", ON_TEXT);
        mouse("press", ON_PLAIN, { ctrlKey: true });
        mouse("release", ON_PLAIN, { ctrlKey: true });
        expect(caret()).toBe(3);
        expect(clicked).toEqual([]);
    });

    it("wins over the document link it is drawn inside", () => {
        const { editor, mouse, clicked } = setup();
        editor.setDocumentLinks([createRange(0, 0, 0, 7)]);
        const opened: unknown[] = [];
        editor.onDidClickDocumentLink((position) => opened.push(position));
        mouse("press", ON_LINK, { ctrlKey: true });
        mouse("release", ON_LINK, { ctrlKey: true });
        expect(clicked).toEqual(["link"]);
        expect(opened).toEqual([]);
        mouse("press", ON_TEXT, { ctrlKey: true });
        mouse("release", ON_TEXT, { ctrlKey: true });
        expect(opened).toHaveLength(1);
        expect(clicked).toEqual(["link"]);
    });
});
