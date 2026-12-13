// The debugger's items in the line's menu on the whole workbench with the synthetic debugger, whose `main.cpp` is a
// real file here: a right click on a line's number or its glyph lane, Add Breakpoint and Disable with the glyphs and
// the BREAKPOINTS view, Add Logpoint... through the quick input, the submenus of a line with several breakpoints,
// Run to Line on a paused session, the group after the debugger's and before an extension's items, and no items in
// a file where breakpoints cannot be set.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { Point } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDebugViewletHarness, type IDebugViewletHarness } from "../../../../../TestUtils/debugViewletHarness.ts";
import { typeText } from "../../../../../TestUtils/domQueries.ts";
import { simulateClick } from "../../../../../TestUtils/simulateClick.ts";
import { MenuRegistryDIToken } from "../../../../platform/actions/common/menuRegistry.ts";
import { ContextKeyServiceDIToken } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { ContextMenuServiceDIToken } from "../../../../platform/contextview/browser/contextMenuService.ts";
import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import { registerExtensionMenus } from "../../../services/extensions/common/extensionMenuContributor.ts";
import type { IBreakpoint } from "../common/debug.ts";

import { DebugServiceDIToken } from "./debugService.ts";

/** `int lineN = N;` on line N: a line's text names it. */
const SOURCE = Array.from({ length: 80 }, (_, i) => `int line${String(i + 1)} = ${String(i + 1)};`).join("\n");

describe("The debugger's items in the line's menu", () => {
    let root: string;
    let main: string;
    let t: IDebugViewletHarness;

    beforeEach(async () => {
        root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "diode-breakpoint-line-menu-")));
        main = path.join(root, "src", "main.cpp");
        fs.mkdirSync(path.dirname(main));
        fs.writeFileSync(main, SOURCE);
        t = await createDebugViewletHarness(root, root);
        t.registerDebugger();
    });

    afterEach(async () => {
        await t.dispose();
        fs.rmSync(root, { recursive: true, force: true });
    });

    function editors() {
        return t.h.container.get(EditorServiceDIToken);
    }

    function breakpoints(): readonly IBreakpoint[] {
        return t.h.container.get(DebugServiceDIToken).getModel().getBreakpoints();
    }

    function menuVisible(): boolean {
        return t.h.container.get(ContextMenuServiceDIToken).isContextMenuVisible();
    }

    /** Opens `file` with the cursor on `line` (1-based), its language allowed breakpoints unless `breakpoints` false. */
    async function open(file: string, line = 1, breakpoints = true): Promise<TextEditorPane> {
        editors().openFile(file);
        const editor = editors().getActiveEditor();
        if (editor === null) throw new Error(`${file} did not open`);
        if (breakpoints) {
            t.h.container
                .get(DebugServiceDIToken)
                .getAdapterManager()
                .registerBreakpoints({ language: editor.languageId });
        }
        editor.goToPosition(line - 1, 0);
        await new Promise((resolve) => setTimeout(resolve));
        return editor;
    }

    /** The cell of line N's number: its last digit, left of the text `int lineN`. */
    function numberOf(line: number): Point {
        const text = t.find(`int line${String(line)} =`);
        const row = t.lines()[text.y].slice(0, text.x);
        return new Point(row.lastIndexOf(String(line)) + String(line).length - 1, text.y);
    }

    /** The glyph lane's cell: two columns left of the right-aligned two-digit number. */
    function laneOf(line: number): Point {
        const number = numberOf(line);
        return new Point(number.x - 3, number.y);
    }

    function glyphAt(line: number): string {
        const lane = laneOf(line);
        return t.lines()[lane.y][lane.x];
    }

    function rightClick(cell: Point): void {
        simulateClick(t.h.testApp, cell.x, cell.y, "right");
    }

    /** A left click on the menu's item. */
    function pick(label: string): void {
        const item = t.find(label);
        simulateClick(t.h.testApp, item.x + 1, item.y);
    }

    /** The menu's rows from the first one with `first` on, as their trimmed texts between the borders. */
    function menuRows(first: string, count: number): string[] {
        const start = t.find(first);
        return t
            .lines()
            .slice(start.y, start.y + count)
            .map((row) =>
                row
                    .slice(start.x - 1)
                    .split(/[│┃]/)[0]
                    .trim(),
            );
    }

    it("Add Breakpoint from the number sets one; Disable from the lane greys it; both reach BREAKPOINTS", async () => {
        await open(main, 2);
        rightClick(numberOf(5));

        expect(menuRows("Add Breakpoint", 4)).toEqual([
            "Add Breakpoint",
            "Add Conditional Breakpoint...",
            "Add Logpoint...",
            "Add Triggered Breakpoint...",
        ]);
        expect(t.screen()).not.toContain("Run to Line");
        pick("Add Breakpoint");

        await vi.waitFor(() => {
            expect(glyphAt(5)).toBe("●");
        });
        expect(breakpoints().map((bp) => [bp.lineNumber, bp.enabled])).toEqual([[5, true]]);
        expect(menuVisible()).toBe(false);
        const vars = t.vars();
        expect(t.h.testApp.backend.getFgAt(laneOf(5))).toBe(vars["debugIcon.breakpointForeground"]);
        const breakpointsView = t.find("BREAKPOINTS");
        expect(t.lines()[breakpointsView.y + 2]).toMatch(/main\.cpp.*5/);

        // A right click on the glyph is the same menu: it neither removes nor toggles the breakpoint.
        rightClick(laneOf(5));
        expect(menuRows("Remove Breakpoint", 3)).toEqual([
            "Remove Breakpoint",
            "Edit Breakpoint...",
            "Disable Breakpoint",
        ]);
        expect(t.screen()).not.toContain("Add Breakpoint");
        expect(breakpoints()).toHaveLength(1);
        pick("Disable Breakpoint");

        await vi.waitFor(() => {
            expect(t.h.testApp.backend.getFgAt(laneOf(5))).toBe(vars["debugIcon.breakpointDisabledForeground"]);
        });
        expect(breakpoints().map((bp) => bp.enabled)).toEqual([false]);
        expect(t.lines()[breakpointsView.y + 2]).toContain("[ ] ● main.cpp");

        rightClick(numberOf(5));
        expect(t.screen()).toContain("Enable Breakpoint");
        t.h.testApp.sendKey("Escape");
        expect(menuVisible()).toBe(false);
        expect(breakpoints().map((bp) => bp.enabled)).toEqual([false]);
    });

    it("Add Logpoint... asks for the message, Enter sets the logpoint; Remove Logpoint takes it without asking", async () => {
        await open(main);
        rightClick(numberOf(7));
        pick("Add Logpoint...");
        await vi.waitFor(() => {
            expect(t.screen()).toContain("Message to log when breakpoint is hit");
        });
        typeText(t.h.testApp, "at {i}");
        t.h.testApp.sendKey("Enter");

        await vi.waitFor(() => {
            expect(glyphAt(7)).toBe("◈");
        });
        expect(breakpoints().map((bp) => [bp.lineNumber, bp.logMessage])).toEqual([[7, "at {i}"]]);

        rightClick(numberOf(7));
        expect(menuRows("Remove Logpoint", 3)).toEqual(["Remove Logpoint", "Edit Logpoint...", "Disable Logpoint"]);
        pick("Remove Logpoint");
        await vi.waitFor(() => {
            expect(breakpoints()).toEqual([]);
        });
        expect(t.screen()).not.toContain("Message to log");
        expect(glyphAt(7)).not.toBe("◈");
    });

    it("several breakpoints on a line: the submenus name each by its column", async () => {
        await open(main);
        await t.h.container
            .get(DebugServiceDIToken)
            .addBreakpoints(editors().getActiveEditor()!.uri, [{ lineNumber: 3 }, { lineNumber: 3, column: 13 }]);
        rightClick(numberOf(3));
        expect(menuRows("Remove Breakpoints", 3)).toEqual([
            "Remove Breakpoints           ›",
            "Edit Breakpoints             ›",
            "Enable/Disable Breakpoints   ›",
        ]);
        t.h.testApp.sendKey("ArrowUp");
        t.h.testApp.sendKey("ArrowRight");
        // Upstream's comparator leaves the line breakpoint, added first, ahead of the inline one.
        expect(menuRows("Disable Line Breakpoint", 2)).toEqual([
            "Disable Line Breakpoint",
            "Disable Inline Breakpoint on Column 13",
        ]);
        pick("Disable Inline Breakpoint on Column 13");
        await vi.waitFor(() => {
            expect(breakpoints().map((bp) => [bp.column, bp.enabled])).toEqual([
                [undefined, true],
                [13, false],
            ]);
        });
    });

    it("on a paused session Run to Line after a separator runs the program to the line", async () => {
        await t.startStopped();
        const editor = await vi.waitFor(() => {
            const active = editors().getActiveEditor();
            expect(active?.uri.fsPath).toBe(main);
            return active!;
        });
        await open(editor.uri.fsPath, 27);
        rightClick(numberOf(31));
        const rows = menuRows("Add Breakpoint", 6);
        expect(rows.slice(0, 4)).toEqual([
            "Add Breakpoint",
            "Add Conditional Breakpoint...",
            "Add Logpoint...",
            "Add Triggered Breakpoint...",
        ]);
        expect(rows[4]).toMatch(/^─{3,}/);
        expect(rows[5]).toBe("Run to Line");
        pick("Run to Line");

        await vi.waitFor(() => {
            expect(t.h.container.get(ContextKeyServiceDIToken).getRaw("debugState")).toBe("stopped");
            const frame = t.h.container.get(DebugServiceDIToken).getViewModel().focusedStackFrame;
            expect(frame?.range.startLineNumber).toBe(31);
        });
    });

    it("the debugger's group comes before an extension's items, a separator between them", async () => {
        t.h.commands.register("test.mark", () => undefined, "Mark This Line");
        const extension = {
            id: "test.ext",
            manifest: {
                name: "ext",
                publisher: "test",
                version: "0.0.1",
                contributes: { menus: { "editor/lineNumber/context": [{ command: "test.mark", group: "marks" }] } },
            },
        } as unknown as IExtension;
        registerExtensionMenus([extension], t.h.container.get(MenuRegistryDIToken));
        await open(main);
        rightClick(numberOf(4));
        const rows = menuRows("Add Breakpoint", 6);
        expect(rows[3]).toBe("Add Triggered Breakpoint...");
        expect(rows[4]).toMatch(/^─{3,}/);
        expect(rows[5]).toBe("Mark This Line");
    });

    it("a file where breakpoints cannot be set has no debugger's items: no menu without other items", async () => {
        const notes = path.join(root, "notes.txt");
        fs.writeFileSync(notes, SOURCE);
        await open(notes, 1, false);
        rightClick(numberOf(4));
        expect(menuVisible()).toBe(false);
        expect(t.screen()).not.toContain("Add Breakpoint");
    });
});
