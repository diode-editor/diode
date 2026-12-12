import { packRgb } from "@tuidom/core/common/colorUtils";
import { BoxConstraints, Offset, Point, Rect, Size } from "@tuidom/core/common/geometryPromitives";
import { StyleFlags } from "@tuidom/core/common/styleFlags";
import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import { ROOT_STYLE_CONTEXT } from "@tuidom/core/dom/styles/tuiStyle";
import { RenderContext } from "@tuidom/core/dom/tuiElement";
import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";
import { TerminalScreen } from "@tuidom/core/rendering/terminalScreen";
import { describe, expect, it } from "vitest";

import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { wrapLinked } from "../../linkElement.ts";

import { NotificationMessageElement, TOAST_MAX_LINES, TOAST_TEXT_WIDTH } from "./notificationMessageElement.ts";

const TEXT_FG = packRgb(1, 2, 3);
const LINK_FG = packRgb(4, 5, 6);
const FOCUS_FG = packRgb(10, 11, 12);
const FOCUS_BG = packRgb(13, 14, 15);
const TEXT_LINK_FG = packRgb(16, 17, 18);

const VARS = {
    "notificationLink.foreground": LINK_FG,
    "textLink.foreground": TEXT_LINK_FG,
    "button.foreground": FOCUS_FG,
    "button.background": FOCUS_BG,
};

const SCREEN = new Size(TOAST_TEXT_WIDTH, 8);

function make(message: string): { readonly element: NotificationMessageElement; readonly opened: string[] } {
    const opened: string[] = [];
    const element = new NotificationMessageElement(message, (href) => opened.push(href));
    element.style = { fg: TEXT_FG };
    return { element, opened };
}

function paint(element: NotificationMessageElement): TerminalScreen {
    const screen = new TerminalScreen(SCREEN);
    element.setStyleVars(VARS);
    element.layout(BoxConstraints.tight(new Size(SCREEN.width, element.lineCount)));
    element.performStyleResolution(ROOT_STYLE_CONTEXT);
    element.render(new RenderContext(screen, new Offset(0, 0), new Rect(new Point(0, 0), SCREEN)));
    return screen;
}

function text(screen: TerminalScreen, y: number): string {
    let line = "";
    for (let x = 0; x < SCREEN.width; x++) line += screen.getCell(new Point(x, y)).char;
    return line.trimEnd();
}

/** `_` under an underlined cell, a space otherwise. */
function marks(screen: TerminalScreen, y: number): string {
    let line = "";
    for (let x = 0; x < SCREEN.width; x++) {
        line += screen.getCell(new Point(x, y)).style & StyleFlags.Underline ? "_" : " ";
    }
    return line.trimEnd();
}

function mouse(app: TestApp, x: number, y: number): void {
    const token = (action: MouseToken["action"]): MouseToken => ({
        kind: "mouse",
        action,
        button: "left",
        x: x + 1,
        y: y + 1,
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        raw: "",
    });
    app.backend.simulateMouse(token("press"));
    app.backend.simulateMouse(token("release"));
}

function mount(message: string): {
    readonly app: TestApp;
    readonly opened: string[];
    readonly element: NotificationMessageElement;
} {
    const { element, opened } = make(message);
    const app = TestApp.createWithContent(element, SCREEN);
    app.render();
    return { app, opened, element };
}

describe("NotificationMessageElement — what is drawn", () => {
    it("a link shows only its label, underlined in the notification link color; the markdown is gone", () => {
        const screen = paint(
            make("Done. [Open settings](command:workbench.action.openSettings) or [site](https://example.com)").element,
        );

        expect(text(screen, 0)).toBe("Done. Open settings or site");
        expect(marks(screen, 0)).toBe("      _____________    ____");
        expect(screen.getCell(new Point(6, 0)).fg).toBe(LINK_FG);
        expect(screen.getCell(new Point(0, 0)).fg).toBe(TEXT_FG);
        expect(screen.getCell(new Point(20, 0)).fg).toBe(TEXT_FG);
    });

    it("anything but `[label](https|http|command|file:…)` stays text as written", () => {
        const raw = "[a](foo) [b](ftp://x) https://example.com [c] (command:x)";
        const { element } = make(raw);
        const screen = paint(element);

        expect(element.links).toHaveLength(0);
        expect(element.lines.join(" ")).toBe(raw);
        expect(marks(screen, 0)).toBe("");
    });

    it("wraps by the visible text: java-debug's progress takes the lines of its labels", () => {
        const { element } = make(
            "[Run 'App'](command:java.show.server.task.status): Resolving launch configuration...",
        );

        expect(element.lines).toEqual(["Run 'App': Resolving launch configuration..."]);
    });

    it("a wrapped link is a link on both lines, and focused it is drawn in button colors on both", () => {
        const { element } = make(`${"word ".repeat(7)}[the link that wraps](command:x) tail`);
        let screen = paint(element);
        expect(element.lines).toEqual([`${"word ".repeat(7)}the link`, "that wraps tail"]);
        expect(marks(screen, 0)).toBe(`${" ".repeat(35)}________`);
        expect(marks(screen, 1)).toBe("__________");

        const app = TestApp.createWithContent(element, SCREEN);
        element.links[0].focus();
        app.render();
        screen = paint(element);
        for (const point of [new Point(35, 0), new Point(42, 0), new Point(0, 1), new Point(9, 1)]) {
            expect(screen.getCell(point).fg).toBe(FOCUS_FG);
            expect(screen.getCell(point).bg).toBe(FOCUS_BG);
            expect(screen.getCell(point).style & StyleFlags.Underline).toBe(StyleFlags.Underline);
        }
        expect(screen.getCell(new Point(11, 1)).bg).not.toBe(FOCUS_BG);
    });

    it("too long text ends in an ellipsis; a link wholly after it is neither drawn nor focusable, a partly seen one is", () => {
        // Nine words fill a line: the link starts on the last line before the ellipsis and wraps into the elided tail.
        const filler = "word ".repeat(9 * (TOAST_MAX_LINES - 2) + 7);
        const { element } = make(`${filler}[seen partially here](command:a) ${"more ".repeat(60)}[hidden](command:b)`);

        expect(element.lineCount).toBe(TOAST_MAX_LINES);
        expect(element.lines.at(-2)).toBe(`${"word ".repeat(7)}seen`);
        expect(element.lines.at(-1)).toBe("…");
        expect(element.lines.join(" ")).not.toContain("hidden");
        expect(element.links).toHaveLength(1);
    });

    it("the width it asks for is its widest line, not its narrowest", () => {
        const element = new NotificationMessageElement(
            `${"a".repeat(30)} [b](command:x) ${"c".repeat(20)} d`,
            () => undefined,
        );

        expect(element.lines.map((line) => line.length)).toEqual([32, 22]);
        expect(element.getMaxIntrinsicWidth(Infinity)).toBe(32);
    });

    it("wide characters in a label keep the columns of the text after it", () => {
        const screen = paint(make("日本 [リンク](command:x) ok").element);

        expect(marks(screen, 0)).toBe("     ______");
        expect(screen.getCell(new Point(12, 0)).char).toBe("o");
    });
});

describe("wrapLinked", () => {
    it("one run per owner: text and each link are whole segments, numbered from `firstLink`", () => {
        expect(wrapLinked(["ab ", { label: "cd" }, { label: "e" }, " f"], 20, 3)).toEqual([
            [
                { text: "ab ", link: -1 },
                { text: "cd", link: 3 },
                { text: "e", link: 4 },
                { text: " f", link: -1 },
            ],
        ]);
    });
});

describe("NotificationMessageElement — activation", () => {
    it("a click on any cell of a label opens its href; a click beside it does nothing", () => {
        const { app, opened } = mount("ab [go](command:probe.go?%5B1%5D) c [web](https://example.com)");

        // "ab go c web": `go` at columns 3–4, `web` at 8–10.
        for (const x of [0, 2, 5, 6, 7, 11, 20]) mouse(app, x, 0);
        expect(opened).toEqual([]);
        mouse(app, 3, 0);
        mouse(app, 4, 0);
        mouse(app, 10, 0);
        mouse(app, 3, 3);
        expect(opened).toEqual(["command:probe.go?%5B1%5D", "command:probe.go?%5B1%5D", "https://example.com"]);
    });

    it("a click on the second line of a wrapped link opens it", () => {
        const { app, opened } = mount(`${"word ".repeat(7)}[the link that wraps](file:///tmp/a.ts)`);

        mouse(app, 2, 1);
        expect(opened).toEqual(["file:///tmp/a.ts"]);
    });

    it("two links in a row without a space, and a link that is the whole message, are separate targets", () => {
        const pair = make("[a](command:one)[b](command:two)");
        expect(pair.element.links).toHaveLength(2);
        expect(pair.element.lines).toEqual(["ab"]);

        const whole = mount("[everything](command:all)");
        mouse(whole.app, 0, 0);
        mouse(whole.app, 9, 0);
        expect(whole.opened).toEqual(["command:all", "command:all"]);
    });

    it.each(["Enter", " "])("%j on a focused link opens it", (key) => {
        const { element, opened } = mount("x [a](command:one) [b](command:two)");
        element.links[1].focus();
        element.links[1].dispatchEvent(new TUIKeyboardEvent("keydown", { key }));

        expect(opened).toEqual(["command:two"]);
    });

    it("other keys on a link open nothing", () => {
        const { element, opened } = mount("[a](command:one)");
        element.links[0].focus();
        element.links[0].dispatchEvent(new TUIKeyboardEvent("keydown", { key: "a" }));

        expect(opened).toEqual([]);
    });
});
