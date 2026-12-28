import { Point } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it } from "vitest";

import type { IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { useBuiltinLanguageEditor } from "../../../TestUtils/builtinLanguageEditor.ts";
import { settle, waitUntil } from "../../../TestUtils/timing.ts";
import { selectionToRange } from "../../editor/common/core/iSelection.ts";

/** The real CSS `wordPattern` of the builtin pack: a hyphen is a part of the word. */
describe("the word of the language in the builtin CSS", () => {
    const editor = useBuiltinLanguageEditor(["css"]);

    const selected = (h: IAppHarness): string => {
        const { viewState } = h.activeEditor();
        return viewState.document.getTextInRange(selectionToRange(viewState.selections[0]));
    };

    /** Background colors of the first `length` cells of the text on its row of the frame. */
    function backgrounds(h: IAppHarness, row: string, length: number): (number | undefined)[] {
        h.testApp.render();
        const screen = h.testApp.backend.screenToString().split("\n");
        const y = screen.findIndex((line) => line.includes(row));
        const x = screen[y].indexOf(row);
        return Array.from({ length }, (_, i) => h.testApp.backend.getBgAt(new Point(x + i, y)));
    }

    it("the whole `font-size` is highlighted, here and at the other occurrence", async () => {
        const h = editor.open("a.css", "a { \n  fon|t-size: 1px;\n}\nb {\n  font-size: 2px;\n  font: x;\n}\n");
        const plain = backgrounds(h, "font: x", 1)[0];
        await waitUntil("the highlight", () => backgrounds(h, "font-size: 2px", 1)[0] !== plain);

        const occurrence = backgrounds(h, "font-size: 2px", 10);
        expect(new Set(occurrence.slice(0, 9)).size).toBe(1);
        expect(occurrence[9]).toBe(plain);
        expect(backgrounds(h, "font: x", 4)).toEqual([plain, plain, plain, plain]);
    });

    it("Expand Selection goes from the subword to the whole word", async () => {
        const h = editor.open("a.css", "a { fon|t-size: 1px; }");
        const seen: string[] = [];
        for (let i = 0; i < 2; i++) {
            h.testApp.sendKey("Shift+Alt+ArrowRight");
            await settle();
            seen.push(selected(h));
        }
        expect(seen).toEqual(["font", "font-size"]);
    });

    it("Ctrl+D still goes by editor.wordSeparators", () => {
        const h = editor.open("a.css", "a { fon|t-size: 1px; }");
        h.testApp.sendKey("Ctrl+D");
        expect(selected(h)).toBe("font");
    });
});
