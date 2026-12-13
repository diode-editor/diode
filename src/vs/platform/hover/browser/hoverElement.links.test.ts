import { BoxConstraints, Offset, Point, Rect, Size } from "@tuidom/core/common/geometryPromitives";
import { StyleFlags } from "@tuidom/core/common/styleFlags";
import { TUIMouseEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import { ROOT_STYLE_CONTEXT } from "@tuidom/core/dom/styles/tuiStyle";
import { RenderContext } from "@tuidom/core/dom/tuiElement";
import { TerminalScreen } from "@tuidom/core/rendering/terminalScreen";
import { describe, expect, it } from "vitest";

import type { ILink } from "../../../base/common/linkedText.ts";
import { darkPlusTheme } from "../../../workbench/services/themes/common/themes/darkPlus.ts";
import { computeThemeVars } from "../../theme/browser/themeStyleVars.ts";
import { WorkbenchTheme } from "../../theme/common/workbenchTheme.ts";

import { type HoverBlock, HoverElement } from "./hoverElement.ts";

function make(blocks: readonly HoverBlock[], maxHeight = 12): { element: HoverElement; clicked: string[] } {
    const element = new HoverElement();
    element.maxWidth = 30;
    element.maxHeight = maxHeight;
    element.setBlocks(blocks);
    const clicked: string[] = [];
    element.onDidClickLink = (link) => {
        clicked.push(link.href);
    };
    const width = element.getMinIntrinsicWidth(0);
    element.layout(BoxConstraints.tight(new Size(width, element.getMinIntrinsicHeight(width))));
    return { element, clicked };
}

function paint(element: HoverElement): TerminalScreen {
    const size = element.layoutSize;
    const screen = new TerminalScreen(size);
    element.setStyleVars(computeThemeVars(WorkbenchTheme.fromThemeFile(darkPlusTheme)));
    element.performStyleResolution(ROOT_STYLE_CONTEXT);
    element.render(new RenderContext(screen, new Offset(0, 0), new Rect(new Point(0, 0), size)));
    return screen;
}

/** `_` under an underlined cell, a space otherwise, row by row. */
function underlines(element: HoverElement): string[] {
    const size = element.layoutSize;
    const screen = paint(element);
    return Array.from({ length: size.height }, (_, y) => {
        let line = "";
        for (let x = 0; x < size.width; x++) {
            line += screen.getCell(new Point(x, y)).style & StyleFlags.Underline ? "_" : " ";
        }
        return line.trimEnd();
    });
}

function click(element: HoverElement, x: number, y: number): void {
    element.dispatchEvent(new TUIMouseEvent("click", { button: "left", screenX: x, screenY: y, localX: x, localY: y }));
}

const docs: ILink = { label: "docs", href: "https://example.com/docs" };
const run: ILink = { label: "run it", href: "command:demo.run" };

describe("HoverElement — links", () => {
    it("only a link's label is underlined; the text and the separator are not", () => {
        const { element } = make([["see ", docs, " here"], "second block"]);

        expect(element.linesFor(26)[0]).toBe("see docs here");
        expect(underlines(element)).toEqual(["", "      ____", "", "", ""]);
    });

    it("links are numbered across lines and blocks: a click opens the one under it", () => {
        const { element, clicked } = make([[docs, "\nnext ", run], [docs]]);

        // Row 1 "docs", row 2 "next run it", row 3 separator, row 4 "docs"; text starts at column 2.
        click(element, 2, 1);
        click(element, 7, 2);
        click(element, 12, 2);
        click(element, 5, 4);
        expect(clicked).toEqual([docs.href, run.href, run.href, docs.href]);
    });

    it("a soft break inside a label is a space: the label stays one link", () => {
        const { element, clicked } = make([["a ", { label: "two\nlines", href: "file:///x" }]]);

        expect(element.linesFor(26)).toEqual(["a two lines"]);
        click(element, 10, 1);
        expect(clicked).toEqual(["file:///x"]);
    });

    it("clicks on the border, beside a label or on a row cut off by maxHeight open nothing", () => {
        const { element, clicked } = make([[docs, "\n", docs, "\n", docs]], 4);

        // Two of the three rows fit between the borders.
        expect(element.layoutSize.height).toBe(4);
        for (const [x, y] of [
            [2, 0],
            [0, 1],
            [1, 1],
            [6, 1],
            [2, 3],
            [2, -1],
        ]) {
            click(element, x, y);
        }
        expect(clicked).toEqual([]);

        click(element, 2, 2);
        expect(clicked).toEqual([docs.href]);
    });

    it("an indented line keeps its indent before a link and on its continuation", () => {
        const { element } = make([["    ", { label: "a long label that wraps", href: "file:///x" }]]);

        expect(element.linesFor(20)).toEqual(["    a long label", "    that wraps"]);
    });

    it("a block of only whitespace is dropped, a block of a link is not", () => {
        const { element } = make([["  ", "\n"], [docs]]);

        expect(element.linesFor(26)).toEqual(["docs"]);
    });

    it("the indent before a link is not part of it", () => {
        const { element, clicked } = make([["  ", docs]]);

        expect(underlines(element)[1]).toBe("    ____");
        click(element, 3, 1);
        expect(clicked).toEqual([]);
    });

    it("links count per line, not the text around them: the next line's link is its own", () => {
        const { element, clicked } = make([["a ", docs, " b c\n", run]]);

        click(element, 2, 2);
        expect(clicked).toEqual([run.href]);
    });

    it("a plain block before a linked one does not shift the links", () => {
        const { element, clicked } = make(["plain", [docs]]);

        // Row 1 "plain", row 2 the separator, row 3 "docs".
        click(element, 2, 3);
        expect(clicked).toEqual([docs.href]);
    });

    it("the separator between blocks is drawn in the border color", () => {
        const { element } = make(["one", [docs]]);
        const theme = WorkbenchTheme.fromThemeFile(darkPlusTheme);

        expect(paint(element).getCell(new Point(3, 2)).fg).toBe(theme.getRequiredColor("editorHoverWidget.border"));
    });

    it("a click on a link with no listener does nothing", () => {
        const element = new HoverElement();
        element.setBlocks([[docs]]);
        const width = element.getMinIntrinsicWidth(0);
        element.layout(BoxConstraints.tight(new Size(width, element.getMinIntrinsicHeight(width))));

        expect(() => {
            click(element, 2, 1);
        }).not.toThrow();
    });

    it("the popup is as wide as a link's label, not its target", () => {
        const label = "a label of 22 columns!";
        const { element } = make([[{ label, href: "https://x" }]], 12);

        expect(element.layoutSize.width).toBe(label.length + 4);
    });
});
