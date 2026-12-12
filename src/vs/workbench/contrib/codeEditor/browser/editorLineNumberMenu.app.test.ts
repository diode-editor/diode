// The line's menu in the app: a right click on a tab editor's line number opens `editor/lineNumber/context` on screen
// (the DI wiring and the popup), Escape closes it with the focus back in the editor, it fits a small terminal, the
// folding column opens nothing, and `editor.contextmenu: false` leaves it alone.

import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { simulateClick } from "../../../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import type { Uri } from "../../../../base/common/uri.ts";
import { createSelection } from "../../../../editor/common/core/iSelection.ts";
import { MenuRegistryDIToken } from "../../../../platform/actions/common/menuRegistry.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { ContextMenuServiceDIToken } from "../../../../platform/contextview/browser/contextMenuService.ts";
import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import { registerExtensionMenus } from "../../../services/extensions/common/extensionMenuContributor.ts";

const TEXT = Array.from({ length: 8 }, (_, i) => `ln${String(i + 1)}`).join("\n");

describe("the line's menu in the app", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let calls: unknown[][];

    async function start(size: Size): Promise<void> {
        ws = createTempWorkspace({ prefix: "diode-line-menu-", files: { "notes.txt": TEXT } });
        h = createAppTestHarness({ workspaceFolder: ws.dir, size });
        await h.workbench.activate();
        calls = [];
        h.commands.register("test.mark", (...args) => calls.push(args), "Mark This Line");
        h.commands.register("test.other", () => undefined, "Other Line Action");
        const extension = {
            id: "test.ext",
            manifest: {
                name: "ext",
                publisher: "test",
                version: "0.0.1",
                contributes: {
                    menus: {
                        "editor/lineNumber/context": [
                            { command: "test.mark", group: "marks@1" },
                            { command: "test.other", group: "marks@2" },
                        ],
                    },
                },
            },
        } as unknown as IExtension;
        registerExtensionMenus([extension], h.container.get(MenuRegistryDIToken));
        h.container.get(EditorServiceDIToken).openFile(ws.path("notes.txt"));
        await vi.waitFor(() => {
            expect(screen()).toContain("ln1");
        });
    }

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    /** The cell of the 0-based line's text start, found on screen. */
    function textCell(line: number): { x: number; y: number } {
        const rows = screen().split("\n");
        const needle = `ln${String(line + 1)}`;
        const y = rows.findIndex((row) => row.includes(needle));
        return { x: rows[y].indexOf(needle), y };
    }

    function rightClick(x: number, y: number): void {
        simulateClick(h.testApp, x, y, "right");
    }

    /** A right click on the line's number: the padding's two columns from the editor's left edge. */
    function rightClickNumber(line: number): void {
        const { x } = h.activeEditor().view.globalPosition;
        rightClick(x + 2, textCell(line).y);
    }

    it("opens on the number, runs the item with { lineNumber, uri }, selects the line", async () => {
        await start(new Size(100, 24));
        const editor = h.activeEditor();

        rightClickNumber(2);

        expect(screen()).toContain("Mark This Line");
        expect(screen()).toContain("Other Line Action");
        // The editor's own menu did not open.
        expect(screen()).not.toContain("Command Palette");
        expect(editor.viewState.selections).toEqual([createSelection(2, 0, 2, 3)]);

        h.testApp.sendKey("Enter");

        expect(calls).toHaveLength(1);
        const [arg] = calls[0] as [{ lineNumber: number; uri: Uri }];
        expect(arg.lineNumber).toBe(3);
        expect(arg.uri.fsPath).toBe(ws.path("notes.txt"));
        expect(screen()).not.toContain("Mark This Line");
    });

    it("Escape closes it and the focus is back in the editor", async () => {
        await start(new Size(100, 24));
        const contextMenu = h.container.get(ContextMenuServiceDIToken);

        rightClickNumber(0);
        expect(contextMenu.isContextMenuVisible()).toBe(true);
        h.testApp.sendKey("Escape");

        expect(contextMenu.isContextMenuVisible()).toBe(false);
        expect(screen()).not.toContain("Mark This Line");
        // Typing reaches the editor: the menu gave the focus back.
        h.testApp.sendKey("Q");
        expect(h.activeEditor().getText()).toContain("Q");
    });

    it("the folding column right of the number opens nothing, the text keeps the editor's menu", async () => {
        await start(new Size(100, 24));
        const { x } = h.activeEditor().view.globalPosition;
        const { x: textX, y } = textCell(1);

        // The gap after the digit, the chevron's column, the gap before the text.
        for (const column of [x + 3, x + 4, textX - 1]) {
            rightClick(column, y);
            expect(h.container.get(ContextMenuServiceDIToken).isContextMenuVisible()).toBe(false);
        }
        rightClick(textX + 2, y);
        expect(screen()).toContain("Command Palette");
    });

    it("editor.contextmenu: false keeps the line's menu", async () => {
        await start(new Size(100, 24));
        await h.container.get(IConfigurationServiceDIToken).updateValue("editor.contextmenu", false);

        rightClickNumber(1);

        expect(screen()).toContain("Mark This Line");
    });

    it("fits a 40×12 terminal at its bottom line", async () => {
        await start(new Size(40, 12));
        const rows = screen().split("\n");
        const shown = rows.flatMap((row) => /ln(\d)/.exec(row)?.[1] ?? []);

        rightClickNumber(Number(shown.at(-1)) - 1);

        const after = screen().split("\n");
        expect(after.some((row) => row.includes("Mark This Line"))).toBe(true);
        expect(after.some((row) => row.includes("Other Line Action"))).toBe(true);
        expect(after).toHaveLength(12);
    });
});
