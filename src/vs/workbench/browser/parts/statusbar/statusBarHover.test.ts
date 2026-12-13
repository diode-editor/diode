import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import { TUIElement } from "@tuidom/core/dom/tuiElement";
import type { MouseAction, MouseButton, MouseToken } from "@tuidom/core/input/rawTerminalToken";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { VFlexElement, vflexFill, vflexFixed } from "@tuidom/elements/layout/vFlexElement";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { CODICON_GLYPHS } from "../../../../base/common/codicons.generated.ts";
import { NULL_LANGUAGE_SERVICE } from "../../../../editor/common/languages/iLanguageService.ts";
import { KeybindingRegistry, parseKeybinding } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import type { IStatusBarEntry, IStatusBarEntryHandle } from "../../../services/statusbar/common/statusBarService.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";

import { createStatusBarHarness, createStatusBarHover, type StatusBarHarness } from "./statusBarComponent.testUtils.ts";
import type { StatusBarHover } from "./statusBarHover.ts";

const theme = WorkbenchTheme.fromThemeFile(darkPlusTheme);
const HOVER_BG = theme.getRequiredColor("editorHoverWidget.background");
const BAR_BG = theme.getRequiredColor("statusBar.background");
const BAR_HOVER_BG = theme.getRequiredColor("statusBarItem.hoverBackground");

/** Receives the keys the popup lets through, like the editor under it. */
class KeySink extends TUIElement {
    public readonly typed: string[] = [];
    /** Keys whose keydown the widget handles and stops, as a list stops its arrows. */
    public readonly consumes = new Set<string>();

    public constructor() {
        super();
        this.focusable = true;
        this.addEventListener("keydown", (event) => {
            if (this.consumes.has(event.key)) event.stopPropagation();
        });
        this.addEventListener("keypress", (event) => {
            this.typed.push(event.key);
        });
    }
}

/** Mouse tokens are 1-based, screen coordinates are 0-based. */
function mouse(x: number, y: number, action: MouseAction = "move", button: MouseButton = "none"): MouseToken {
    return {
        kind: "mouse",
        button,
        x: x + 1,
        y: y + 1,
        action,
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        raw: "",
    };
}

interface IHarness {
    readonly app: TestApp;
    readonly body: BodyElement;
    readonly bar: StatusBarHarness;
    readonly hover: StatusBarHover;
    readonly sink: KeySink;
    readonly size: Size;
    add(entry: Partial<IStatusBarEntry> & { id: string }): IStatusBarEntryHandle;
    /** Screen cells of the entry's segment, edge spaces included. */
    cellsOf(id: string): number[];
    moveTo(id: string, offset?: number): void;
    /** Press and release on the entry. */
    press(id: string, button: MouseButton): void;
    moveAway(): void;
    rows(): string[];
    /** The popup's rows, border included; empty when closed. */
    popup(): string[];
    popupBox(): { x: number; y: number; width: number; height: number } | null;
    setDelay(ms: number): void;
}

function setup(size = new Size(60, 12), settings: Record<string, unknown> = {}): IHarness {
    const body = new BodyElement();
    const app = TestApp.create(body, size);
    const configuration = createTestConfigurationService(settings);
    const keybindings = new KeybindingRegistry();
    keybindings.register(parseKeybinding("ctrl+p"), "workbench.action.quickOpen");
    const hover = createStatusBarHover(body, app.backend, configuration, keybindings);
    const bar = createStatusBarHarness(NULL_LANGUAGE_SERVICE, hover);
    const sink = new KeySink();
    const column = new VFlexElement();
    column.addChild(sink, { height: vflexFill(), width: "fill" });
    column.addChild(bar.component.view, { height: vflexFixed(1), width: "fill" });
    body.setContent(column);
    app.render();
    sink.focus();
    const row = size.height - 1;

    const labelOf = (id: string): TextLabelElement => {
        const label = app.querySelector(`#statusBarItem-${id}`);
        if (!(label instanceof TextLabelElement)) throw new Error(`no segment for "${id}"`);
        return label;
    };
    const cellsOf = (id: string): number[] => {
        const label = labelOf(id);
        return Array.from({ length: label.layoutSize.width }, (_, i) => label.globalPosition.x + i);
    };
    const popupBox = (): { x: number; y: number; width: number; height: number } | null => {
        if (!hover.isOpen()) return null;
        const { x, y } = hover.view.globalPosition;
        return { x, y, width: hover.view.layoutSize.width, height: hover.view.layoutSize.height };
    };
    const rows = (): string[] => app.backend.screenToString().split("\n");

    return {
        app,
        body,
        bar,
        hover,
        sink,
        size,
        add: (entry) => {
            const handle = bar.statusBarService.addEntry({
                text: entry.id,
                name: entry.id,
                alignment: "left",
                priority: 100,
                ...entry,
            });
            app.render();
            return handle;
        },
        cellsOf,
        moveTo: (id, offset = 1) => {
            app.backend.simulateMouse(mouse(cellsOf(id)[offset], row));
            app.render();
        },
        press: (id, button) => {
            const x = cellsOf(id)[1];
            app.backend.simulateMouse(mouse(x, row, "press", button));
            app.backend.simulateMouse(mouse(x, row, "release", button));
            app.render();
        },
        moveAway: () => {
            app.backend.simulateMouse(mouse(size.width - 2, 0));
            app.render();
        },
        rows,
        popup: () => {
            const box = popupBox();
            if (box === null) return [];
            return rows()
                .slice(box.y, box.y + box.height)
                .map((line) => line.slice(box.x, box.x + box.width));
        },
        popupBox,
        setDelay: (ms) => {
            void configuration.updateValue("workbench.hover.delay", ms);
        },
    };
}

function advance(h: IHarness, ms: number): void {
    vi.advanceTimersByTime(ms);
    h.app.render();
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});

afterEach(() => {
    vi.useRealTimers();
});

describe("StatusBarHover — showing after workbench.hover.delay", () => {
    it("the tooltip appears above the entry after 500 ms, not before", () => {
        const h = setup(new Size(80, 12));
        h.add({ id: "lint", text: "CSVLint", tooltip: "Error. Number of fields is not consistent" });

        h.moveTo("lint");
        advance(h, 499);
        expect(h.hover.isOpen()).toBe(false);
        expect(h.rows().join("\n")).not.toContain("Number of fields");

        advance(h, 1);
        expect(h.popup().join("\n")).toContain("Error. Number of fields is not consistent");
        expect(h.app.querySelector("#statusBarHover")).toBe(h.hover.view);
        const box = h.popupBox();
        // The bottom border is the row right above the bar, the left edge is the entry's.
        expect(box?.x).toBe(h.cellsOf("lint")[0]);
        expect((box?.y ?? 0) + (box?.height ?? 0)).toBe(h.size.height - 1);
        expect(h.app.backend.getBgAt(new Point((box?.x ?? 0) + 2, box?.y ?? 0))).toBe(HOVER_BG);
    });

    it("leaving before the delay shows nothing", () => {
        const h = setup();
        h.add({ id: "lint", tooltip: "tip" });

        h.moveTo("lint");
        advance(h, 300);
        h.moveAway();
        advance(h, 1000);

        expect(h.hover.isOpen()).toBe(false);
    });

    it("moving inside the entry does not restart the timer", () => {
        const h = setup();
        h.add({ id: "lint", text: "CSVLint", tooltip: "tip" });

        h.moveTo("lint", 1);
        advance(h, 300);
        h.moveTo("lint", 3);
        advance(h, 200);

        expect(h.hover.isOpen()).toBe(true);
    });

    it("the delay is read on every show; 0 shows at once", () => {
        const h = setup(new Size(60, 12), { "workbench.hover.delay": 1000 });
        h.add({ id: "lint", tooltip: "tip" });

        h.moveTo("lint");
        advance(h, 999);
        expect(h.hover.isOpen()).toBe(false);
        advance(h, 1);
        expect(h.hover.isOpen()).toBe(true);

        h.moveAway();
        h.setDelay(0);
        advance(h, 1000);
        h.moveTo("lint");
        expect(h.hover.isOpen()).toBe(true);
    });

    it("an entry without onClick has a tooltip too, and still no hover highlight", () => {
        const h = setup();
        h.add({ id: "inert", text: "Inert", tooltip: "tip" });

        h.moveTo("inert");
        advance(h, 500);

        expect(h.hover.isOpen()).toBe(true);
        expect(h.app.backend.getBgAt(new Point(h.cellsOf("inert")[1], h.size.height - 1))).toBe(BAR_BG);
        expect(BAR_BG).not.toBe(BAR_HOVER_BG);
    });

    it.each([
        ["undefined", undefined],
        ["an empty string", ""],
        ["whitespace", "  \n "],
        ["markdown with an empty value", { value: "" }],
    ])("%s is no tooltip", (_name, tooltip) => {
        const h = setup();
        h.add({ id: "lint", tooltip });

        h.moveTo("lint");
        advance(h, 1000);

        expect(h.hover.isOpen()).toBe(false);
    });
});

describe("StatusBarHover — geometry", () => {
    it("at the right edge of a narrow terminal the popup moves left and stays within the screen", () => {
        const h = setup(new Size(40, 12));
        h.add({ id: "column", text: "Col", alignment: "right", priority: -1000, tooltip: "a".repeat(30) });

        h.moveTo("column");
        advance(h, 500);

        const box = h.popupBox();
        expect(box?.x).toBeLessThan(h.cellsOf("column")[0]);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBe(40);
        expect(h.popup().join("\n")).toContain("a".repeat(30));
    });

    it("width follows the longest line up to 70 columns; longer lines wrap by words", () => {
        const h = setup(new Size(100, 12));
        const words = Array.from({ length: 20 }, (_, i) => `word${String(i)}`).join(" ");
        h.add({ id: "lint", tooltip: words });

        h.moveTo("lint");
        advance(h, 500);

        expect(h.popupBox()?.width).toBe(70);
        const text = h.popup().join(" ");
        for (let i = 0; i < 20; i++) expect(text).toContain(`word${String(i)}`);
    });

    it("no wider than the terminal", () => {
        const h = setup(new Size(30, 12));
        h.add({ id: "lint", tooltip: "x".repeat(50) });

        h.moveTo("lint");
        advance(h, 500);

        expect(h.popupBox()?.width).toBe(30);
    });

    it("height is cut at floor(0.9 × rows), and the bar's row stays uncovered", () => {
        const h = setup(new Size(60, 12));
        const lines = Array.from({ length: 30 }, (_, i) => `line ${String(i)}`).join("\n");
        h.add({ id: "lint", text: "CSVLint", tooltip: lines });

        h.moveTo("lint");
        advance(h, 500);

        expect(h.popupBox()?.height).toBe(10);
        const bar = h.rows()[11];
        expect(bar).toContain("CSVLint");
        expect(h.popup().join("\n")).toContain("line 0");
        expect(h.popup().join("\n")).not.toContain("line 29");
    });

    it("a resize closes the open popup", () => {
        const h = setup(new Size(60, 12));
        h.add({ id: "lint", tooltip: "tip" });
        h.moveTo("lint");
        advance(h, 500);

        h.app.backend.resize(new Size(50, 10));
        h.app.render();

        expect(h.hover.isOpen()).toBe(false);
        expect(h.rows().join("\n")).not.toContain("tip");
    });
});

describe("StatusBarHover — content", () => {
    it("a string is literal: markdown, links and icons stay as written, newlines break lines", () => {
        const h = setup();
        h.add({ id: "lint", tooltip: "**x** [a](b) $(zap)\nsecond" });

        h.moveTo("lint");
        advance(h, 500);

        const popup = h.popup();
        expect(popup.join("\n")).toContain("**x** [a](b) $(zap)");
        expect(popup.findIndex((line) => line.includes("second"))).toBe(
            popup.findIndex((line) => line.includes("**x**")) + 1,
        );
    });

    it("markdown is stripped as in the editor hover; `---` splits blocks with a separator", () => {
        const h = setup();
        h.add({ id: "lint", tooltip: { value: "**Error.** see [docs](https://x)\n\n---\n\nClick to recheck" } });

        h.moveTo("lint");
        advance(h, 500);

        const popup = h.popup();
        expect(popup.join("\n")).toContain("Error. see docs");
        expect(popup.join("\n")).not.toContain("**");
        // Inside the frame: the top border is made of the same `─`.
        const separator = popup.findIndex((line) => line.startsWith("│") && line.includes("───"));
        expect(separator).toBeGreaterThan(popup.findIndex((line) => line.includes("Error.")));
        expect(popup.findIndex((line) => line.includes("Click to recheck"))).toBe(separator + 1);
    });

    it("a line indented with a tab keeps its leading indentation, like one indented with spaces", () => {
        const h = setup();
        h.add({ id: "lint", tooltip: "first\n\tby tab\n    by spaces" });

        h.moveTo("lint");
        advance(h, 500);

        const popup = h.popup();
        const column = (text: string): number => {
            const line = popup.find((l) => l.includes(text));
            if (line === undefined) throw new Error(`"${text}" is not in the popup:\n${popup.join("\n")}`);
            return line.indexOf(text);
        };
        expect(column("by spaces")).toBeGreaterThan(column("first"));
        expect(column("by tab")).toBeGreaterThan(column("first"));
    });

    it("with supportThemeIcons `$(name)` is a glyph and `\\$(name)` is literal; without it both stay literal", () => {
        const h = setup();
        const zap = CODICON_GLYPHS.zap;
        h.add({ id: "icons", tooltip: { value: "$(zap) live \\$(zap) escaped", supportThemeIcons: true } });
        h.add({ id: "plain", priority: 50, tooltip: { value: "$(zap) plain" } });

        h.moveTo("icons");
        advance(h, 500);
        expect(h.popup().join("\n")).toContain(`${zap} live $(zap) escaped`);

        h.moveTo("plain");
        advance(h, 500);
        expect(h.popup().join("\n")).toContain("$(zap) plain");
    });
});

describe("StatusBarHover — closing", () => {
    it("the mouse leaving the entry closes the popup, also onto another cell of the bar", () => {
        const h = setup();
        h.add({ id: "lint", tooltip: "tip" });
        h.add({ id: "other", priority: 1 });

        h.moveTo("lint");
        advance(h, 500);
        h.moveTo("other");
        expect(h.hover.isOpen()).toBe(false);

        h.moveTo("lint");
        advance(h, 500);
        h.moveAway();
        expect(h.hover.isOpen()).toBe(false);
    });

    it("a left press closes the popup, the click runs the command, and the tooltip waits for the next entry", () => {
        const h = setup();
        const onClick = vi.fn();
        h.add({ id: "lint", tooltip: "tip", onClick });
        h.moveTo("lint");
        advance(h, 500);

        h.press("lint", "left");

        expect(h.hover.isOpen()).toBe(false);
        expect(onClick).toHaveBeenCalledOnce();
        h.moveTo("lint", 2);
        advance(h, 1000);
        expect(h.hover.isOpen()).toBe(false);

        h.moveAway();
        h.moveTo("lint");
        advance(h, 500);
        expect(h.hover.isOpen()).toBe(true);
    });

    it("a press before the delay cancels the pending show", () => {
        const h = setup();
        h.add({ id: "lint", tooltip: "tip" });
        h.moveTo("lint");
        advance(h, 200);

        h.press("lint", "left");
        advance(h, 1000);

        expect(h.hover.isOpen()).toBe(false);
    });

    it("a right press closes the popup and opens the visibility menu", () => {
        const h = setup();
        h.add({ id: "lint", tooltip: "tip" });
        h.moveTo("lint");
        advance(h, 500);

        h.press("lint", "right");

        expect(h.hover.isOpen()).toBe(false);
        expect(h.rows().join("\n")).toContain("Hide 'lint'");
    });

    it("an unbound key (a letter, Escape) closes the popup and still reaches the editor; a bound key does not", () => {
        const h = setup();
        h.add({ id: "lint", tooltip: "tip" });
        h.moveTo("lint");
        advance(h, 500);

        // Global shortcuts stay live under the popup.
        expect(h.body.overlayLayer.hasKeyboardCapturingOverlay()).toBe(false);
        h.app.sendKey("Ctrl+P");
        h.app.render();
        expect(h.hover.isOpen()).toBe(true);

        h.app.sendKey("a");
        h.app.render();
        expect(h.hover.isOpen()).toBe(false);
        expect(h.sink.typed).toContain("a");

        h.moveAway();
        h.moveTo("lint");
        advance(h, 500);
        h.app.sendKey("Escape");
        h.app.render();
        expect(h.hover.isOpen()).toBe(false);
    });

    it("a key the focused widget handles and stops still closes the popup", () => {
        const h = setup();
        h.sink.consumes.add("ArrowDown");
        h.add({ id: "lint", tooltip: "tip" });
        h.moveTo("lint");
        advance(h, 500);

        h.app.sendKey("ArrowDown");
        h.app.render();

        expect(h.hover.isOpen()).toBe(false);
    });

    it("typing while the show is pending does not cancel it: keys close only an open popup", () => {
        const h = setup();
        h.add({ id: "lint", tooltip: "tip" });
        h.moveTo("lint");
        h.app.sendKey("a");
        advance(h, 300);
        h.app.sendKey("b");
        advance(h, 200);

        expect(h.hover.isOpen()).toBe(true);
        expect(h.sink.typed).toEqual(["a", "b"]);
    });

    it("disposing the bar closes its popup", () => {
        const h = setup();
        h.add({ id: "lint", tooltip: "tip" });
        h.moveTo("lint");
        advance(h, 500);

        h.bar.component.dispose();
        h.app.render();

        expect(h.rows().join("\n")).not.toContain("tip");
    });

    it("a lone modifier keydown leaves the popup open", () => {
        const h = setup();
        h.add({ id: "lint", tooltip: "tip" });
        h.moveTo("lint");
        advance(h, 500);

        // Kitty reports a lone modifier as a keydown with the modifier's name.
        h.sink.dispatchEvent(new TUIKeyboardEvent("keydown", { key: "Shift", shiftKey: true, bubbles: true }));
        expect(h.hover.isOpen()).toBe(true);
    });

    it.each([
        [
            "hidden by the extension",
            (handle: IStatusBarEntryHandle) => {
                handle.dispose();
            },
        ],
        [
            "hidden from the visibility menu",
            (_handle: IStatusBarEntryHandle, h: IHarness) => {
                h.bar.statusBarService.setHidden("lint", true);
            },
        ],
    ])("an entry %s closes its popup", (_name, remove) => {
        const h = setup();
        const handle = h.add({ id: "lint", tooltip: "tip" });
        h.add({ id: "next", priority: 1, tooltip: "next tip" });

        h.moveTo("lint");
        advance(h, 500);
        remove(handle, h);
        h.app.render();
        expect(h.hover.isOpen()).toBe(false);
        expect(h.rows().join("\n")).not.toContain("tip");

        // The label under the mouse now shows another entry: still nothing until the mouse enters again.
        advance(h, 1000);
        expect(h.hover.isOpen()).toBe(false);
    });

    it("an entry removed while its show is pending is not shown", () => {
        const h = setup();
        const handle = h.add({ id: "lint", tooltip: "tip" });

        h.moveTo("lint");
        advance(h, 200);
        handle.dispose();
        advance(h, 1000);

        expect(h.hover.isOpen()).toBe(false);
    });
});

describe("StatusBarHover — live updates", () => {
    it("a markdown tooltip with a new value or flag replaces the open popup in place", () => {
        const h = setup();
        const handle = h.add({ id: "lint", tooltip: { value: "$(zap) Processing" } });
        h.moveTo("lint");
        advance(h, 500);

        handle.update({ tooltip: { value: "$(zap) Processing", supportThemeIcons: true } });
        h.app.render();
        expect(h.popup().join("\n")).toContain(`${CODICON_GLYPHS.zap} Processing`);

        handle.update({ tooltip: { value: "$(zap) Done", supportThemeIcons: true } });
        h.app.render();
        expect(h.popup().join("\n")).toContain(`${CODICON_GLYPHS.zap} Done`);

        handle.update({ tooltip: "plain" });
        h.app.render();
        expect(h.popup().join("\n")).toContain("plain");
    });

    it("a new tooltip replaces the open one in place, and a taller one grows upward", () => {
        const h = setup();
        const handle = h.add({ id: "lint", tooltip: "Processing" });
        h.moveTo("lint");
        advance(h, 500);
        expect(h.popup().join("\n")).toContain("Processing");

        handle.update({ tooltip: "Error. Number of fields is not consistent\nClick to recheck" });
        h.app.render();

        const popup = h.popup().join("\n");
        expect(popup).toContain("Number of fields");
        expect(popup).toContain("Click to recheck");
        expect(popup).not.toContain("Processing");
        const box = h.popupBox();
        expect(box?.height).toBe(4);
        expect((box?.y ?? 0) + (box?.height ?? 0)).toBe(h.size.height - 1);
    });

    it("an emptied tooltip closes the popup; a change of text or color alone keeps it", () => {
        const h = setup();
        const handle = h.add({ id: "lint", tooltip: "tip" });
        h.moveTo("lint");
        advance(h, 500);

        handle.update({ text: "CSVLint!", color: BAR_HOVER_BG });
        h.app.render();
        expect(h.hover.isOpen()).toBe(true);

        handle.update({ tooltip: "" });
        h.app.render();
        expect(h.hover.isOpen()).toBe(false);
    });

    it("a tooltip that appears under a resting mouse waits for the next entry, even within the delay", () => {
        const h = setup();
        const handle = h.add({ id: "lint", tooltip: " " });
        h.moveTo("lint");
        advance(h, 200);

        handle.update({ tooltip: "late" });
        advance(h, 1000);
        expect(h.hover.isOpen()).toBe(false);

        h.moveAway();
        h.moveTo("lint");
        advance(h, 500);
        expect(h.popup().join("\n")).toContain("late");
    });
});

describe("StatusBarHover — moving between entries (instantHover)", () => {
    it("from an open popup the neighbor's tooltip shows at once", () => {
        const h = setup();
        h.add({ id: "a", tooltip: "first tip" });
        h.add({ id: "b", priority: 1, tooltip: "second tip" });

        h.moveTo("a");
        advance(h, 500);
        h.moveTo("b");

        expect(h.popup().join("\n")).toContain("second tip");
        expect(h.popupBox()?.x).toBe(h.cellsOf("b")[0]);
    });

    it("within 200 ms of a close the next shows at once; from 200 ms on the usual delay applies", () => {
        const h = setup();
        h.add({ id: "a", tooltip: "first tip" });
        h.add({ id: "b", priority: 1, tooltip: "second tip" });
        h.add({ id: "c", priority: 0 });

        h.moveTo("a");
        advance(h, 500);
        h.moveTo("c");
        advance(h, 150);
        h.moveTo("b");
        expect(h.hover.isOpen()).toBe(true);

        h.moveTo("c");
        advance(h, 200);
        h.moveTo("a");
        expect(h.hover.isOpen()).toBe(false);
        advance(h, 500);
        expect(h.hover.isOpen()).toBe(true);
    });
});
