import { Point } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it } from "vitest";

import type { IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { useBuiltinLanguageEditor } from "../../../TestUtils/builtinLanguageEditor.ts";
import { simulateClick } from "../../../TestUtils/simulateClick.ts";
import { USUAL_WORD_SEPARATORS } from "../../editor/common/core/wordHelper.ts";
import { IConfigurationServiceDIToken } from "../../platform/configuration/common/iConfigurationServiceDIToken.ts";

const WITHOUT_HYPHEN = USUAL_WORD_SEPARATORS.replace("-", "");
const CSS_ONLY = { "[css]": { "editor.wordSeparators": WITHOUT_HYPHEN } };

/** `editor.wordSeparators` in the whole app: the setting, the language block, the keys, the mouse and the frame. */
describe("editor.wordSeparators", () => {
    const editor = useBuiltinLanguageEditor(["css"]);

    const selected = (h: IAppHarness): string => h.activeEditor().viewState.getSelectedText();
    const carets = (h: IAppHarness): number[] =>
        h.activeEditor().viewState.selections.map((selection) => selection.active.character);

    /** The cell of the first character of `text` in the frame. */
    function cellOf(h: IAppHarness, text: string): Point {
        h.testApp.render();
        const screen = h.testApp.backend.screenToString().split("\n");
        const y = screen.findIndex((line) => line.includes(text));
        return new Point(screen[y].indexOf(text), y);
    }

    /** Double clicks the first character of `text`; how many cells from it then look selected in the frame. */
    function doubleClick(h: IAppHarness, text: string): number {
        const { x, y } = cellOf(h, text);
        const background = (dx: number): number | undefined => h.testApp.backend.getBgAt(new Point(x + dx, y));
        const plain = background(0);
        simulateClick(h.testApp, x, y);
        simulateClick(h.testApp, x, y);
        h.testApp.render();
        let length = 0;
        while (background(length) !== plain) length++;
        return length;
    }

    it("a double click selects the whole `font-size` in the language with its own separators", () => {
        const h = editor.open("a.css", "|a { font-size: 1px; }", CSS_ONLY);
        expect(doubleClick(h, "font-size")).toBe("font-size".length);
        expect(selected(h)).toBe("font-size");
    });

    it("by default, and in a language without the block, a hyphen separates words", () => {
        for (const [file, settings] of [
            ["a.css", {}],
            ["a.txt", CSS_ONLY],
        ] as const) {
            const h = editor.open(file, "|a { font-size: 1px; }", settings);
            expect(doubleClick(h, "font-size")).toBe("font".length);
            expect(selected(h)).toBe("font");
        }
    });

    it("a change of the setting applies to the open editor", async () => {
        const h = editor.open("a.css", "|a { font-size: 1px; }");
        await h.container.get(IConfigurationServiceDIToken).updateValue("editor.wordSeparators", WITHOUT_HYPHEN);
        expect(doubleClick(h, "font-size")).toBe("font-size".length);
    });

    it("Ctrl+Right and Ctrl+Left step over the whole word", () => {
        const h = editor.open("a.css", "|font-size: 1px", CSS_ONLY);
        const seen: number[] = [];
        for (const key of ["Ctrl+ArrowRight", "Ctrl+ArrowRight", "Ctrl+ArrowLeft", "Ctrl+ArrowLeft"]) {
            h.testApp.sendKey(key);
            seen.push(...carets(h));
        }
        expect(seen).toEqual([9, 11, 9, 0]);
    });

    // Alt+Backspace: Ctrl+Backspace of a legacy terminal.
    it.each([
        ["Alt+Backspace", "a { font-size|: 1px; }"],
        ["Ctrl+Delete", "a { |font-size: 1px; }"],
    ])("%s deletes the whole word", (key, text) => {
        const h = editor.open("a.css", text, CSS_ONLY);
        h.testApp.sendKey(key);
        expect(h.activeEditor().getText()).toBe("a { : 1px; }");
        expect(cellOf(h, "a { : 1px; }").y).toBeGreaterThan(0);
    });

    it("Ctrl+D selects the whole word and then only its whole occurrences", () => {
        const h = editor.open("a.css", "fo|nt font-size font", CSS_ONLY);
        h.testApp.sendKey("Ctrl+D");
        h.testApp.sendKey("Ctrl+D");
        expect(carets(h)).toEqual([4, 19]);

        const whole = editor.open("a.css", "font fo|nt-size", CSS_ONLY);
        whole.testApp.sendKey("Ctrl+D");
        expect(selected(whole)).toBe("font-size");
    });

    it("Ctrl+D with cursors at different words expands each to its whole word", () => {
        const h = editor.open("a.css", "fo|nt-size\ntop-left", CSS_ONLY);
        h.testApp.sendKey("Ctrl+Alt+ArrowDown");
        h.testApp.sendKey("Ctrl+D");
        expect(carets(h)).toEqual([9, 8]);
    });

    it("Select All Occurrences goes by the same words", async () => {
        const h = editor.open("a.css", "fo|nt font-size font", CSS_ONLY);
        await h.commands.execute("editor.action.selectHighlights");
        expect(carets(h)).toEqual([4, 19]);
    });

    it("a quote is not doubled after a character that is no separator", () => {
        const typed = (settings?: Record<string, unknown>): string => {
            const h = editor.open("a.css", "a-|", settings);
            h.testApp.sendKey('"');
            return h.activeEditor().getText();
        };
        expect(typed(CSS_ONLY)).toBe('a-"');
        expect(typed()).toBe('a-""');
    });
});
