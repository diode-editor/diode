import { DEFAULT_COLOR } from "@tuidom/core/common/colorUtils";
import { BoxConstraints, Offset, Point, Size } from "@tuidom/core/common/geometryPromitives";
import { ROOT_STYLE_CONTEXT } from "@tuidom/core/dom/styles/tuiStyle";
import { RenderContext } from "@tuidom/core/dom/tuiElement";
import { TerminalScreen } from "@tuidom/core/rendering/terminalScreen";
import { MockTerminalBackend } from "@tuidom/testing/mockTerminalBackend";
import { describe, expect, it } from "vitest";

import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";
import { ThemeService } from "../../../services/themes/common/themeService.ts";

import { ConfirmSaveDialog, saveFileQuestion } from "./confirmSaveDialog.ts";

const theme = WorkbenchTheme.fromThemeFile(darkPlusTheme);

function renderDialog(filename: string): MockTerminalBackend {
    const dialog = new ConfirmSaveDialog(saveFileQuestion(filename));
    const view = dialog.view;
    const w = view.getMaxIntrinsicWidth(0);
    const h = view.getMaxIntrinsicHeight(w);
    const size = new Size(w, h);
    const backend = new MockTerminalBackend(size);
    const termScreen = new TerminalScreen(size);

    view.localPosition = new Offset(0, 0);
    view.performStyleResolution(ROOT_STYLE_CONTEXT);
    view.layout(BoxConstraints.tight(size));
    view.render(new RenderContext(termScreen));
    termScreen.flush(backend);
    return backend;
}

describe("ConfirmSaveDialog", () => {
    it("padding cells use the themed dialog background, not transparent", () => {
        const backend = renderDialog("test.ts");
        const bg = theme.getRequiredColor("editorWidget.background");

        // Border at x=0; header (title y=1 + separator y=2) → first content row y=3; padding left=2 → x=1..2.
        const leftPad0 = new Point(1, 3);
        const leftPad1 = new Point(2, 3);

        expect(backend.getBgAt(leftPad0)).toBe(bg);
        expect(backend.getBgAt(leftPad0)).not.toBe(DEFAULT_COLOR);
        expect(backend.getBgAt(leftPad1)).toBe(bg);
        expect(backend.getBgAt(leftPad1)).not.toBe(DEFAULT_COLOR);
    });

    /** Between the borders, without the padding on the right. */
    const linesOf = (backend: MockTerminalBackend): string[] =>
        backend
            .screenToString()
            .split("\n")
            .slice(3, -1)
            .map((line) => line.slice(3, -1).trimEnd());

    it("the question about a file, line by line", () => {
        expect(linesOf(renderDialog("test.ts"))).toEqual([
            "! Do you want to save the changes you made to",
            "   test.ts?",
            "",
            "   Your changes will be lost if you don't save",
            "   them.",
            "",
            "     [ Don't Save ]  [ Cancel ]  [ Save ]",
        ]);
    });

    it("the exclamation mark warns, the detail is dimmer than the message", () => {
        const backend = renderDialog("test.ts");
        const message = backend.getFgAt(new Point(5, 3));

        expect(backend.getFgAt(new Point(3, 3))).toBe(theme.getRequiredColor("editorWarning.foreground"));
        expect(message).not.toBe(theme.getRequiredColor("editorWarning.foreground"));
        expect(backend.getFgAt(new Point(6, 6))).not.toBe(message);
    });

    it("a name of 66 columns is shown whole, a longer one by its end", () => {
        const name = Array.from({ length: 70 }, (_, i) => String.fromCharCode(97 + (i % 26))).join("");

        expect(linesOf(renderDialog(name.slice(-66)))[1]).toBe(`   ${name.slice(-66)}?`);
        expect(linesOf(renderDialog(name.slice(-67)))[1]).toBe(`   ...${name.slice(-63)}?`);
    });
});
