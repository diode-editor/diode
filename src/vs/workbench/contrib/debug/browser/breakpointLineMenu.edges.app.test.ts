// The debugger's items in the line's menu at their edges, on the whole workbench with the synthetic debugger: the
// Add ... items that ask through the quick input (Enter sets, Escape sets nothing), the caret left where it was,
// Remove of a breakpoint with a condition without a question, Edit... of the line's breakpoint, Enable of a disabled
// logpoint, each submenu item acting on its own breakpoint only, a lone inline breakpoint, no items without an
// enabled debugger, and the lane's left click still toggling after the menu.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { Point } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDebugViewletHarness, type IDebugViewletHarness } from "../../../../../TestUtils/debugViewletHarness.ts";
import { typeText } from "../../../../../TestUtils/domQueries.ts";
import { simulateClick } from "../../../../../TestUtils/simulateClick.ts";
import { ContextMenuServiceDIToken } from "../../../../platform/contextview/browser/contextMenuService.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import type { IBreakpoint } from "../common/debug.ts";

import { DebugServiceDIToken } from "./debugService.ts";

/** `int lineN = N;` on line N: a line's text names it. */
const SOURCE = Array.from({ length: 80 }, (_, i) => `int line${String(i + 1)} = ${String(i + 1)};`).join("\n");

describe("The debugger's items in the line's menu at their edges", () => {
    let root: string;
    let main: string;
    let t: IDebugViewletHarness;

    beforeEach(async () => {
        root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "diode-breakpoint-line-menu-edges-")));
        main = path.join(root, "src", "main.cpp");
        fs.mkdirSync(path.dirname(main));
        fs.writeFileSync(main, SOURCE);
        t = await createDebugViewletHarness(root, root);
    });

    afterEach(async () => {
        await t.dispose();
        fs.rmSync(root, { recursive: true, force: true });
    });

    function editors() {
        return t.h.container.get(EditorServiceDIToken);
    }

    function debug() {
        return t.h.container.get(DebugServiceDIToken);
    }

    function breakpoints(): readonly IBreakpoint[] {
        return debug().getModel().getBreakpoints();
    }

    function menuVisible(): boolean {
        return t.h.container.get(ContextMenuServiceDIToken).isContextMenuVisible();
    }

    /** Opens `file` with the cursor on `line` (1-based); its language allows breakpoints. */
    async function open(file: string, line = 1): Promise<TextEditorPane> {
        editors().openFile(file);
        const editor = editors().getActiveEditor();
        if (editor === null) throw new Error(`${file} did not open`);
        debug().getAdapterManager().registerBreakpoints({ language: editor.languageId });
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

    function rightClick(cell: Point): void {
        simulateClick(t.h.testApp, cell.x, cell.y, "right");
    }

    /** A left click on the menu's item. */
    function pick(label: string): void {
        const item = t.find(label);
        simulateClick(t.h.testApp, item.x + 1, item.y);
    }

    /** Opens the submenu `label` of the open menu by a click on it. */
    async function openSubmenu(label: string): Promise<void> {
        pick(label);
        await new Promise((resolve) => setTimeout(resolve));
    }

    describe("with an enabled debugger", () => {
        beforeEach(() => {
            t.registerDebugger();
        });

        it("Add Conditional Breakpoint... asks for the condition; Enter sets a breakpoint with it", async () => {
            await open(main);
            rightClick(numberOf(6));
            pick("Add Conditional Breakpoint...");
            await vi.waitFor(() => {
                expect(t.screen()).toContain("Break when expression evaluates to true");
            });
            expect(breakpoints()).toEqual([]);
            typeText(t.h.testApp, "x > 3");
            t.h.testApp.sendKey("Enter");

            await vi.waitFor(() => {
                expect(breakpoints().map((bp) => [bp.lineNumber, bp.condition])).toEqual([[6, "x > 3"]]);
            });
            expect(t.screen()).not.toContain("Break when expression evaluates to true");
        });

        it("Add Conditional Breakpoint... then Escape sets nothing", async () => {
            await open(main);
            rightClick(numberOf(6));
            pick("Add Conditional Breakpoint...");
            await vi.waitFor(() => {
                expect(t.screen()).toContain("Break when expression evaluates to true");
            });
            typeText(t.h.testApp, "x > 3");
            t.h.testApp.sendKey("Escape");

            await vi.waitFor(() => {
                expect(t.screen()).not.toContain("Break when expression evaluates to true");
            });
            await new Promise((resolve) => setTimeout(resolve, 20));
            expect(breakpoints()).toEqual([]);
        });

        it("Add Triggered Breakpoint... asks which breakpoint to wait for and sets one triggered by it", async () => {
            const editor = await open(main);
            await debug().addBreakpoints(editor.uri, [{ lineNumber: 2 }]);
            rightClick(numberOf(9));
            pick("Add Triggered Breakpoint...");
            await vi.waitFor(() => {
                expect(t.screen()).toContain("Select breakpoint");
            });
            expect(breakpoints()).toHaveLength(1);
            t.h.testApp.sendKey("Enter");
            await vi.waitFor(() => {
                expect(t.screen()).toContain("Wait for Breakpoint");
            });
            t.h.testApp.sendKey("Enter");

            const trigger = breakpoints()[0];
            await vi.waitFor(() => {
                expect(breakpoints().map((bp) => [bp.lineNumber, bp.triggeredBy])).toEqual([
                    [2, undefined],
                    [9, trigger.getId()],
                ]);
            });
        });

        it("Add Breakpoint leaves the selection as the right click (#1374) left it", async () => {
            const editor = await open(main, 3);
            editor.goToPosition(2, 4);
            await new Promise((resolve) => setTimeout(resolve));
            rightClick(numberOf(12));
            const before = JSON.stringify(editor.viewState.selections);
            pick("Add Breakpoint");
            await vi.waitFor(() => {
                expect(breakpoints().map((bp) => bp.lineNumber)).toEqual([12]);
            });
            expect(JSON.stringify(editor.viewState.selections)).toBe(before);
        });

        it("Remove Breakpoint of a breakpoint with a condition removes it at once, without a question", async () => {
            const editor = await open(main);
            await debug().addBreakpoints(editor.uri, [{ lineNumber: 4, condition: "x == 1" }]);
            rightClick(numberOf(4));
            pick("Remove Breakpoint");

            await vi.waitFor(() => {
                expect(breakpoints()).toEqual([]);
            });
            expect(menuVisible()).toBe(false);
            expect(t.screen()).not.toMatch(/condition|Remove/i);
        });

        it("Edit Breakpoint... asks for the line's breakpoint's condition; Enter sets it on that breakpoint", async () => {
            const editor = await open(main);
            await debug().addBreakpoints(editor.uri, [{ lineNumber: 8 }]);
            rightClick(numberOf(8));
            pick("Edit Breakpoint...");
            await vi.waitFor(() => {
                expect(t.screen()).toContain("Break when expression evaluates to true");
            });
            typeText(t.h.testApp, "y < 0");
            t.h.testApp.sendKey("Enter");

            await vi.waitFor(() => {
                expect(breakpoints().map((bp) => [bp.lineNumber, bp.condition])).toEqual([[8, "y < 0"]]);
            });
        });

        it("Edit Logpoint... asks for the logpoint's message; Enter replaces it", async () => {
            const editor = await open(main);
            await debug().addBreakpoints(editor.uri, [{ lineNumber: 8, logMessage: "old" }]);
            rightClick(numberOf(8));
            pick("Edit Logpoint...");
            await vi.waitFor(() => {
                expect(t.screen()).toContain("Log Message");
            });
            for (let i = 0; i < 3; i++) t.h.testApp.sendKey("Backspace");
            typeText(t.h.testApp, "new");
            t.h.testApp.sendKey("Enter");

            await vi.waitFor(() => {
                expect(breakpoints().map((bp) => [bp.lineNumber, bp.logMessage])).toEqual([[8, "new"]]);
            });
        });

        it("a disabled logpoint offers Enable Logpoint, which enables it", async () => {
            const editor = await open(main);
            await debug().addBreakpoints(editor.uri, [{ lineNumber: 5, logMessage: "hi", enabled: false }]);
            rightClick(numberOf(5));
            const item = t.find("Remove Logpoint");
            const rows = t
                .lines()
                .slice(item.y, item.y + 3)
                .map((row) =>
                    row
                        .slice(item.x - 1)
                        .split(/[│┃]/)[0]
                        .trim(),
                );
            expect(rows).toEqual(["Remove Logpoint", "Edit Logpoint...", "Enable Logpoint"]);
            pick("Enable Logpoint");
            await vi.waitFor(() => {
                expect(breakpoints().map((bp) => [bp.logMessage, bp.enabled])).toEqual([["hi", true]]);
            });
        });

        it("a lone inline breakpoint is the one-breakpoint case: Remove Breakpoint takes it", async () => {
            const editor = await open(main);
            await debug().addBreakpoints(editor.uri, [{ lineNumber: 3, column: 13 }]);
            rightClick(numberOf(3));
            expect(t.screen()).toContain("Remove Breakpoint");
            expect(t.screen()).not.toContain("Remove Breakpoints");
            pick("Remove Breakpoint");
            await vi.waitFor(() => {
                expect(breakpoints()).toEqual([]);
            });
        });

        it("several breakpoints: Remove Line Breakpoint removes only the line breakpoint", async () => {
            const editor = await open(main);
            await debug().addBreakpoints(editor.uri, [{ lineNumber: 3 }, { lineNumber: 3, column: 13 }]);
            rightClick(numberOf(3));
            await openSubmenu("Remove Breakpoints");
            expect(t.screen()).toContain("Remove Inline Breakpoint on Column 13");
            pick("Remove Line Breakpoint");
            await vi.waitFor(() => {
                expect(breakpoints().map((bp) => [bp.lineNumber, bp.column])).toEqual([[3, 13]]);
            });
        });

        it("several breakpoints: the disabled one is offered Enable, the enabled one Disable", async () => {
            const editor = await open(main);
            await debug().addBreakpoints(editor.uri, [
                { lineNumber: 3, enabled: false },
                { lineNumber: 3, column: 13 },
            ]);
            rightClick(numberOf(3));
            await openSubmenu("Enable/Disable Breakpoints");
            expect(t.screen()).toContain("Enable Line Breakpoint");
            expect(t.screen()).toContain("Disable Inline Breakpoint on Column 13");
            expect(t.screen()).not.toContain("Disable Line Breakpoint");
            pick("Enable Line Breakpoint");
            await vi.waitFor(() => {
                expect(breakpoints().map((bp) => [bp.column, bp.enabled])).toEqual([
                    [undefined, true],
                    [13, true],
                ]);
            });
        });

        it("several breakpoints: Edit Inline Breakpoint on Column 13 sets the condition on that one only", async () => {
            const editor = await open(main);
            await debug().addBreakpoints(editor.uri, [{ lineNumber: 3 }, { lineNumber: 3, column: 13 }]);
            rightClick(numberOf(3));
            await openSubmenu("Edit Breakpoints");
            pick("Edit Inline Breakpoint on Column 13");
            await vi.waitFor(() => {
                expect(t.screen()).toContain("Break when expression evaluates to true");
            });
            typeText(t.h.testApp, "z");
            t.h.testApp.sendKey("Enter");
            await vi.waitFor(() => {
                expect(breakpoints().map((bp) => [bp.column, bp.condition])).toEqual([
                    [undefined, undefined],
                    [13, "z"],
                ]);
            });
        });

        it("after the menu a left click on the lane still toggles the line's breakpoint", async () => {
            await open(main);
            rightClick(laneOf(10));
            expect(menuVisible()).toBe(true);
            t.h.testApp.sendKey("Escape");
            expect(breakpoints()).toEqual([]);
            simulateClick(t.h.testApp, laneOf(10).x, laneOf(10).y);
            await vi.waitFor(() => {
                expect(breakpoints().map((bp) => bp.lineNumber)).toEqual([10]);
            });
            simulateClick(t.h.testApp, laneOf(10).x, laneOf(10).y);
            await vi.waitFor(() => {
                expect(breakpoints()).toEqual([]);
            });
        });
    });

    it("without an enabled debugger a language that allows breakpoints has no debugger's items: no menu", async () => {
        await open(main);
        rightClick(numberOf(4));
        expect(t.screen()).not.toContain("Add Breakpoint");
        expect(menuVisible()).toBe(false);
    });
});
