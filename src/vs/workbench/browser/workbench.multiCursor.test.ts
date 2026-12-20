import { packRgb } from "@tuidom/core/common/colorUtils";
import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import type { EditorElement } from "../../editor/browser/editorElement.ts";

/** `editorCursor.foreground` from Dark+: the block cursor's background in the frame. */
const CARET_BG = packRgb(0xae, 0xaf, 0xad);

describe("Workbench — multi-cursor from a real keyboard", () => {
    let ws: ITempWorkspace;

    function createTestContext(content: string, size = new Size(80, 24)): { h: IAppHarness; editor: EditorElement } {
        const filePath = ws.writeFile("test.ts", content);
        const h = createAppTestHarness({ openFile: filePath, size });
        h.workbench.focusEditor();
        const editor = h.testApp.querySelector("EditorElement") as EditorElement;
        return { h, editor };
    }

    function actives(editor: EditorElement): number[][] {
        return editor.viewState.selections.map((sel) => [sel.active.line, sel.active.character]);
    }

    beforeEach(() => {
        ws = createTempWorkspace({ prefix: "diode-multi-cursor-" });
    });

    afterEach(() => {
        ws.dispose();
    });

    it("Ctrl+Alt+ArrowDown adds a cursor on the line below", () => {
        const { h, editor } = createTestContext("alpha\nbeta\ngamma");

        h.testApp.sendKey("Ctrl+Alt+ArrowDown");

        expect(actives(editor)).toEqual([
            [0, 0],
            [1, 0],
        ]);
    });

    it("Shift+Alt+ArrowDown gives the same result (fallback keybinding for legacy terminals)", () => {
        const { h, editor } = createTestContext("alpha\nbeta\ngamma");

        h.testApp.sendKey("Shift+Alt+ArrowDown");

        expect(editor.viewState.selections).toHaveLength(2);
    });

    it("Ctrl+Alt+ArrowUp from the bottom cursor extends the group upward", () => {
        const { h, editor } = createTestContext("alpha\nbeta\ngamma");
        editor.viewState.goToPosition(2, 0);

        h.testApp.sendKey("Ctrl+Alt+ArrowUp");

        expect(actives(editor).map((pair) => pair[0])).toEqual([1, 2]);
    });

    it("typing inserts the character at every cursor", () => {
        const { h, editor } = createTestContext("alpha\nbeta");

        h.testApp.sendKey("Ctrl+Alt+ArrowDown");
        h.testApp.sendKey("X");

        expect(editor.viewState.document.getText()).toBe("Xalpha\nXbeta");
    });

    it("Backspace deletes at every cursor", () => {
        const { h, editor } = createTestContext("alpha\nbeta");
        editor.viewState.goToPosition(0, 1);

        h.testApp.sendKey("Ctrl+Alt+ArrowDown");
        h.testApp.sendKey("Backspace");

        expect(editor.viewState.document.getText()).toBe("lpha\neta");
    });

    it("Escape removes secondary cursors", () => {
        const { h, editor } = createTestContext("alpha\nbeta");

        h.testApp.sendKey("Ctrl+Alt+ArrowDown");
        expect(editor.viewState.selections).toHaveLength(2);

        h.testApp.sendKey("Escape");
        expect(editor.viewState.selections).toHaveLength(1);
    });

    it("the second cursor reaches the frame, not just the model", () => {
        const { h, editor } = createTestContext("alpha\nbeta");

        h.testApp.sendKey("Ctrl+Alt+ArrowDown");
        h.testApp.render();

        const gw = editor.gutterWidth;
        const origin = editor.globalPosition;
        expect(h.testApp.backend.getBgAt(new Point(origin.x + gw, origin.y + 1))).toBe(CARET_BG);
    });

    it("the status bar shows the selection count", () => {
        // Wide enough for the whole right group whatever the terminal-environment segment reads (ssh, tmux):
        // on an overflowing bar `Ln, Col` is the first segment to go, as in VS Code.
        const { h } = createTestContext("alpha\nbeta", new Size(120, 24));

        h.testApp.sendKey("Ctrl+Alt+ArrowDown");
        h.testApp.render();

        expect(h.testApp.backend.screenToString()).toContain("(2 selections)");
    });
});
