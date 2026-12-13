import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import type { MouseAction, MouseButton } from "@tuidom/core/input/rawTerminalToken";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { advance, type IHarness, mouse, setup } from "../../../../../TestUtils/statusBarHoverHarness.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import type { IStatusBarEntryHandle, StatusBarTooltip } from "../../../services/statusbar/common/statusBarService.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";

const theme = WorkbenchTheme.fromThemeFile(darkPlusTheme);
const LINK_FG = theme.getRequiredColor("textLink.foreground");
const TEXT_FG = theme.getRequiredColor("editorHoverWidget.foreground");

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});

afterEach(() => {
    vi.useRealTimers();
});

/** Opens the popup of a single entry `lint` with `tooltip`; the entry's command records its runs. */
function open(
    tooltip: StatusBarTooltip,
    size = new Size(60, 12),
): IHarness & { ran: unknown[][]; handle: IStatusBarEntryHandle } {
    const h = setup(size);
    const ran: unknown[][] = [];
    h.commands.register("demo.run", (...args: unknown[]) => {
        ran.push(args);
    });
    const handle = h.add({ id: "lint", text: "CSVLint", tooltip });
    h.moveTo("lint");
    advance(h, 500);
    expect(h.hover.isOpen()).toBe(true);
    return Object.assign(h, { ran, handle });
}

/** From the entry straight up onto the popup's bottom border. */
function ontoPopup(h: IHarness): void {
    at(h, new Point(h.cellsOf("lint")[1], h.size.height - 2));
}

/** Screen cell of the `nth` occurrence of `text` in the popup. */
function cellOf(h: IHarness, text: string, nth = 0): Point {
    let seen = 0;
    for (const [y, line] of h.rows().entries()) {
        let x = line.indexOf(text);
        while (x >= 0) {
            if (seen++ === nth) return new Point(x, y);
            x = line.indexOf(text, x + 1);
        }
    }
    throw new Error(`"${text}" is not on the screen:\n${h.rows().join("\n")}`);
}

function at(h: IHarness, cell: Point, action: MouseAction = "move", button: MouseButton = "none"): void {
    h.app.backend.simulateMouse(mouse(cell.x, cell.y, action, button));
    h.app.render();
}

function click(h: IHarness, cell: Point): void {
    at(h, cell);
    at(h, cell, "press", "left");
    at(h, cell, "release", "left");
}

function fgOf(h: IHarness, text: string): number[] {
    const { x, y } = cellOf(h, text);
    return Array.from({ length: text.length }, (_, i) => h.app.backend.getFgAt(new Point(x + i, y)));
}

const TRUSTED = "[Run](command:demo.run) · [Docs](https://example.com)";

describe("StatusBarHover — links: what is drawn", () => {
    it("a link's label is in textLink.foreground, the text around it is not", () => {
        const h = open({ value: TRUSTED, isTrusted: true });

        expect(h.popup().join("\n")).toContain("Run · Docs");
        expect(fgOf(h, "Run")).toEqual([LINK_FG, LINK_FG, LINK_FG]);
        expect(fgOf(h, "Docs")).toEqual([LINK_FG, LINK_FG, LINK_FG, LINK_FG]);
        expect(fgOf(h, "·")).toEqual([TEXT_FG]);
        expect(LINK_FG).not.toBe(TEXT_FG);
    });

    it("a label broken by the wrap is a link on both rows", () => {
        const h = open({ value: `${"word ".repeat(9)}[the link that wraps](https://example.com)` }, new Size(30, 12));

        // "word ×9" fills two rows of 26: the label starts at the end of the second.
        const popup = h.popup();
        expect(popup[2]).toMatch(/ the +│$/);
        expect(popup[3]).toMatch(/^│ link that wraps/);
        expect(fgOf(h, "the")).toEqual([LINK_FG, LINK_FG, LINK_FG]);
        expect(fgOf(h, "word")).toEqual(new Array<number>(4).fill(TEXT_FG));
        expect(fgOf(h, "link that wraps")).toEqual(new Array<number>(15).fill(LINK_FG));

        click(h, cellOf(h, "wraps"));
        expect(h.external).toEqual(["https://example.com"]);
    });

    it.each([
        ["an untrusted command", { value: "[Run](command:demo.run)" }],
        ["a command trusted as false", { value: "[Run](command:demo.run)", isTrusted: false }],
        [
            "a command not among enabledCommands",
            { value: "[Run](command:demo.run)", isTrusted: { enabledCommands: ["other"] } },
        ],
        ["an unknown scheme", { value: "[Run](ftp://example.com)", isTrusted: true }],
        ["a link without a scheme", { value: "[Run](README.md)", isTrusted: true }],
    ])("%s is plain text and a click on it does nothing", (_name, tooltip) => {
        const h = open(tooltip);

        expect(h.popup().join("\n")).toContain("Run");
        expect(fgOf(h, "Run")).toEqual([TEXT_FG, TEXT_FG, TEXT_FG]);
        click(h, cellOf(h, "Run"));
        expect([h.ran, h.external, h.files]).toEqual([[], [], []]);
        expect(h.hover.isOpen()).toBe(true);
    });

    it("a string tooltip never has links: `[a](b)` is literal text", () => {
        const h = open("see [Docs](https://example.com)");

        expect(h.popup().join("\n")).toContain("[Docs](https://example.com)");
        expect(fgOf(h, "Docs")).toEqual(new Array<number>(4).fill(TEXT_FG));
    });
});

describe("StatusBarHover — links: clicking", () => {
    it("a trusted command link runs the command with its parsed arguments; the popup stays", () => {
        const h = open({ value: "[Run](command:demo.run?%5B1%2C%22two%22%5D)", isTrusted: true });

        click(h, cellOf(h, "Run"));

        expect(h.ran).toEqual([[1, "two"]]);
        expect(h.hover.isOpen()).toBe(true);
    });

    it("a command among enabledCommands runs, another one in the same tooltip is text", () => {
        const h = open({
            value: "[Run](command:demo.run) [Other](command:demo.other)",
            isTrusted: { enabledCommands: ["demo.run"] },
        });
        const other: unknown[] = [];
        h.commands.register("demo.other", () => other.push(1));

        click(h, cellOf(h, "Other"));
        click(h, cellOf(h, "Run"));

        expect(h.ran).toEqual([[]]);
        expect(other).toEqual([]);
    });

    it("https and mailto go to the external opener, file opens in the editor", () => {
        const h = open({
            value: "[Docs](https://example.com/a) [Mail](mailto:a@example.com) [File](file:///tmp/a%20b.ts)",
        });

        click(h, cellOf(h, "Docs"));
        click(h, cellOf(h, "Mail"));
        click(h, cellOf(h, "File"));

        expect(h.external).toEqual(["https://example.com/a", "mailto:a@example.com"]);
        expect(h.files).toEqual(["/tmp/a b.ts"]);
    });

    it("a click on the popup beside a link does nothing and keeps it open", () => {
        const h = open({ value: TRUSTED, isTrusted: true });

        const box = h.popupBox();
        const run = cellOf(h, "Run");
        for (const cell of [new Point(run.x - 1, run.y), cellOf(h, "·"), new Point(box?.x ?? 0, box?.y ?? 0)]) {
            click(h, cell);
        }

        expect([h.ran, h.external]).toEqual([[], []]);
        expect(h.hover.isOpen()).toBe(true);
    });

    it("a failing command link does not throw out of the click", () => {
        const h = open({ value: "[Fail](command:demo.fail)", isTrusted: true });
        h.commands.register("demo.fail", () => Promise.reject(new Error("boom")));

        expect(() => {
            click(h, cellOf(h, "Fail"));
        }).not.toThrow();
        expect(h.hover.isOpen()).toBe(true);
    });
});

describe("StatusBarHover — links: the mouse can move onto the popup", () => {
    it("markdown with a link stays open while the mouse is on the popup, and the link is clickable", () => {
        const h = open({ value: TRUSTED, isTrusted: true });

        ontoPopup(h);
        advance(h, 1000);
        expect(h.hover.isOpen()).toBe(true);

        click(h, cellOf(h, "Run"));
        expect(h.ran).toEqual([[]]);
    });

    it.each([
        ["off the popup and the entry", true],
        ["off the entry onto empty space", false],
    ])("%s it closes after 200 ms, not before", (_name, viaPopup) => {
        const h = open({ value: TRUSTED, isTrusted: true });
        if (viaPopup) ontoPopup(h);

        h.moveAway();
        advance(h, 199);
        expect(h.hover.isOpen()).toBe(true);
        advance(h, 1);
        expect(h.hover.isOpen()).toBe(false);
    });

    it("back onto the popup or the entry within 200 ms keeps it open", () => {
        const h = open({ value: TRUSTED, isTrusted: true });

        h.moveAway();
        advance(h, 150);
        ontoPopup(h);
        advance(h, 1000);
        expect(h.hover.isOpen()).toBe(true);

        h.moveAway();
        advance(h, 150);
        h.moveTo("lint");
        advance(h, 1000);
        expect(h.hover.isOpen()).toBe(true);
        expect(h.popup().join("\n")).toContain("Run · Docs");
    });

    it.each([
        ["a string", "see [Docs](https://example.com)"],
        ["markdown without links", { value: "**bold** only" }],
    ])("%s closes as soon as the mouse leaves the entry, also onto the popup", (_name, tooltip) => {
        const h = open(tooltip);

        ontoPopup(h);

        expect(h.hover.isOpen()).toBe(false);
    });

    it("upstream's naive check: an untrusted command link or `</a>` is enough to keep it open", () => {
        for (const value of ["[Run](command:demo.run)", "<a href='x'>x</a> tail"]) {
            const h = open({ value });
            ontoPopup(h);
            expect(h.hover.isOpen()).toBe(true);
        }
    });

    it("a press on the popup does not close it", () => {
        const h = open({ value: TRUSTED, isTrusted: true });
        const cell = cellOf(h, "·");

        at(h, cell);
        at(h, cell, "press", "left");
        advance(h, 1000);

        expect(h.hover.isOpen()).toBe(true);
    });

    it("an unbound key still closes it while the mouse is on the popup; back on the entry it opens after the delay", () => {
        const h = open({ value: TRUSTED, isTrusted: true });
        ontoPopup(h);

        h.app.backend.sendKey("x");
        h.app.render();
        expect(h.hover.isOpen()).toBe(false);
        expect(h.popup()).toEqual([]);
        expect(h.popupBox()).toBeNull();

        // Off the closed popup onto the entry: nothing left over from the popup cancels the new show.
        h.moveTo("lint");
        advance(h, 500);
        expect(h.hover.isOpen()).toBe(true);
    });

    it("the harness names a missing entry", () => {
        const h = open({ value: TRUSTED });

        expect(() => h.cellsOf("missing")).toThrow('no segment for "missing"');
    });

    it("another entry's tooltip replaces it at once", () => {
        const h = open({ value: TRUSTED, isTrusted: true });
        h.add({ id: "next", priority: 1, tooltip: "next tip" });

        h.moveTo("next");

        expect(h.popup().join("\n")).toContain("next tip");
        expect(h.popup().join("\n")).not.toContain("Docs");
    });
});

describe("StatusBarHover — links: live updates", () => {
    it("a new value re-reads the links: a new link is clickable, a removed one is gone", () => {
        const h = open({ value: "[Docs](https://example.com/old)" });
        ontoPopup(h);

        h.handle.update({ tooltip: { value: "now [Fresh](https://example.com/new)" } });
        h.app.render();
        click(h, cellOf(h, "Fresh"));

        expect(h.external).toEqual(["https://example.com/new"]);
        expect(h.popup().join("\n")).not.toContain("Docs");
    });

    it("links gone while the mouse is on the popup close it; on the entry it stays", () => {
        const h = open({ value: TRUSTED });

        h.handle.update({ tooltip: { value: "no links now" } });
        h.app.render();
        expect(h.popup().join("\n")).toContain("no links now");

        h.handle.update({ tooltip: { value: TRUSTED } });
        h.app.render();
        ontoPopup(h);
        h.handle.update({ tooltip: { value: "no links now" } });
        h.app.render();

        expect(h.hover.isOpen()).toBe(false);
    });

    it("a link added under the mouse makes the popup sticky", () => {
        const h = open({ value: "plain" });

        h.handle.update({ tooltip: { value: TRUSTED } });
        h.app.render();
        ontoPopup(h);

        expect(h.hover.isOpen()).toBe(true);
    });
});

describe("StatusBarHover — links: CommonMark link syntax", () => {
    it("balanced parentheses in the target belong to the URL (Wikipedia-style links)", () => {
        const h = open({ value: "[Wiki](https://en.wikipedia.org/wiki/Foo_(bar)) end" });

        expect(h.popup().join("\n")).toContain("Wiki end");
        click(h, cellOf(h, "Wiki"));

        expect(h.external).toEqual(["https://en.wikipedia.org/wiki/Foo_(bar)"]);
    });

    it("balanced brackets inside the label keep it one link", () => {
        const h = open({ value: "[a [b] c](https://example.com/n)" });

        expect(h.popup().join("\n")).toContain("a [b] c");
        expect(h.popup().join("\n")).not.toContain("](");
        click(h, cellOf(h, "[b] c"));

        expect(h.external).toEqual(["https://example.com/n"]);
    });
});
