import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTempWorkspace, type ITempWorkspace } from "../../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../../TestUtils/testConfigurationService.ts";
import { createTestEditorContextMenuController } from "../../../../TestUtils/testEditorContextMenu.ts";
import { createCursorSelection } from "../../../editor/common/core/iSelection.ts";
import type { CodeLensCommand } from "../../../editor/common/languages/iCodeLensSource.ts";
import { NULL_LANGUAGE_SERVICE } from "../../../editor/common/languages/iLanguageService.ts";
import { NULL_TOKEN_STYLE_RESOLVER } from "../../../editor/common/languages/iTokenStyleResolver.ts";
import { TokenizationRegistry } from "../../../editor/common/languages/tokenizationRegistry.ts";
import type { CommandAction } from "../../../platform/actions/common/commandAction.ts";
import { registerAction } from "../../../platform/actions/common/commandAction.ts";
import { MenuId } from "../../../platform/actions/common/menuId.ts";
import { CommandRegistry } from "../../../platform/commands/common/commandRegistry.ts";
import { CommandRegistryDIToken } from "../../../platform/commands/common/commandRegistry.ts";
import { NULL_FILE_WATCHER } from "../../../platform/files/common/iFileWatcher.ts";
import { Container } from "../../../platform/instantiation/common/diContainer.ts";
import { KeybindingRegistry, parseKeybinding } from "../../../platform/keybinding/common/keybindingRegistry.ts";
import { NULL_LOG_SERVICE } from "../../../platform/log/common/nullLogService.ts";
import { WorkbenchTheme } from "../../../platform/theme/common/workbenchTheme.ts";
import { UndoRedoService } from "../../../platform/undoRedo/common/undoRedoService.ts";
import { EditorService } from "../../services/editor/browser/editorService.ts";
import { EditorServiceDIToken } from "../../services/editor/common/editorService.ts";
import { HistoryService, HistoryServiceDIToken } from "../../services/history/browser/historyService.ts";
import { NotificationServiceDIToken } from "../../services/notification/browser/notificationService.ts";
import { darkPlusTheme } from "../../services/themes/common/themes/darkPlus.ts";
import { ThemeService } from "../../services/themes/common/themeService.ts";
import { QuickInputServiceDIToken } from "../parts/quickinput/quickInputService.ts";

import {
    cursorBottomAction,
    cursorBottomSelectAction,
    cursorDownAction,
    cursorDownSelectAction,
    cursorEndAction,
    cursorEndSelectAction,
    cursorHomeAction,
    cursorHomeSelectAction,
    cursorLeftAction,
    cursorLeftSelectAction,
    cursorLineEndAction,
    cursorLineStartAction,
    cursorMoveAction,
    cursorPageDownAction,
    cursorPageDownSelectAction,
    cursorPageUpAction,
    cursorPageUpSelectAction,
    cursorRightAction,
    cursorRightSelectAction,
    cursorTopAction,
    cursorTopSelectAction,
    cursorUpAction,
    cursorUpSelectAction,
    cursorWordLeftAction,
    cursorWordLeftSelectAction,
    cursorWordRightAction,
    cursorWordRightSelectAction,
    editorScrollAction,
    revealLineAction,
    scrollLineDownAction,
    scrollLineUpAction,
    showLensesInCurrentLineAction,
    toggleInlayHintsAction,
    toggleWordWrapAction,
} from "./editorActions.ts";

const CONTENT = ["hello world", "second line", ...Array.from({ length: 28 }, (_, i) => `line ${String(i + 2)}`)].join(
    "\n",
);

let ws: ITempWorkspace;

function createGroup(): EditorService {
    const themeService = new ThemeService(WorkbenchTheme.fromThemeFile(darkPlusTheme));
    return new EditorService(
        themeService,
        new TokenizationRegistry(),
        NULL_TOKEN_STYLE_RESOLVER,
        NULL_LANGUAGE_SERVICE,
        createTestConfigurationService(),
        new UndoRedoService(),
        NULL_FILE_WATCHER,
        createTestEditorContextMenuController(),
        NULL_LOG_SERVICE,
    );
}

function openEditor(content: string = CONTENT) {
    const ctrl = createGroup();
    const filePath = ws.writeFile("doc.txt", content);
    ctrl.openFile(filePath);
    const editor = ctrl.getActiveEditor();
    if (editor === null) throw new Error("no active editor");

    const commands = new CommandRegistry();
    const keybindings = new KeybindingRegistry();
    const accessor = new Container();
    accessor.bind(EditorServiceDIToken, () => ctrl);

    function exec(action: CommandAction, ...args: unknown[]): void {
        registerAction(commands, keybindings, accessor, action);
        commands.execute(action.id, ...args);
    }
    function setCursor(line: number, character: number): void {
        editor!.viewState.selections = [createCursorSelection(line, character)];
    }
    return { ctrl, editor, exec, setCursor };
}

beforeEach(() => {
    ws = createTempWorkspace({ prefix: "diode-editor-actions-" });
});
afterEach(() => {
    ws.dispose();
});

describe("EditorActions — cursor movement moves the real cursor", () => {
    const cases: { action: CommandAction; from: [number, number]; to: [number, number] }[] = [
        { action: cursorLeftAction, from: [0, 3], to: [0, 2] },
        { action: cursorRightAction, from: [0, 3], to: [0, 4] },
        { action: cursorUpAction, from: [1, 3], to: [0, 3] },
        { action: cursorDownAction, from: [0, 3], to: [1, 3] },
        { action: cursorHomeAction, from: [0, 5], to: [0, 0] },
        { action: cursorEndAction, from: [0, 3], to: [0, 11] },
        { action: cursorTopAction, from: [2, 2], to: [0, 0] },
        { action: cursorBottomAction, from: [0, 0], to: [29, "line 29".length] },
        { action: cursorWordLeftAction, from: [0, 11], to: [0, 6] },
        { action: cursorWordRightAction, from: [0, 0], to: [0, 6] },
    ];

    for (const { action, from, to } of cases) {
        it(`${action.id}: (${from.join(",")}) -> (${to.join(",")})`, () => {
            const { editor, exec, setCursor } = openEditor();
            setCursor(from[0], from[1]);
            exec(action);
            expect(editor.viewState.selections[0].active).toEqual({ line: to[0], character: to[1] });
            expect(editor.viewState.selections[0].anchor).toEqual({ line: to[0], character: to[1] });
        });
    }
});

describe("EditorActions — select variants keep the anchor and extend to the new active", () => {
    const cases: { action: CommandAction; from: [number, number]; active: [number, number] }[] = [
        { action: cursorLeftSelectAction, from: [1, 3], active: [1, 2] },
        { action: cursorRightSelectAction, from: [1, 3], active: [1, 4] },
        { action: cursorUpSelectAction, from: [1, 3], active: [0, 3] },
        { action: cursorDownSelectAction, from: [1, 3], active: [2, 3] },
        { action: cursorHomeSelectAction, from: [1, 3], active: [1, 0] },
        { action: cursorEndSelectAction, from: [1, 3], active: [1, 11] },
        { action: cursorTopSelectAction, from: [1, 3], active: [0, 0] },
        { action: cursorWordRightSelectAction, from: [1, 0], active: [1, 7] },
        { action: cursorWordLeftSelectAction, from: [1, 6], active: [1, 0] },
    ];

    for (const { action, from, active } of cases) {
        it(`${action.id} extends selection from (${from.join(",")})`, () => {
            const { editor, exec, setCursor } = openEditor();
            setCursor(from[0], from[1]);
            exec(action);
            const sel = editor.viewState.selections[0];
            expect(sel.anchor).toEqual({ line: from[0], character: from[1] });
            expect(sel.active).toEqual({ line: active[0], character: active[1] });
        });
    }
});

describe("EditorActions — smart home", () => {
    it("cursorHome toggles between the first non-whitespace character and column 0", () => {
        const { editor, exec, setCursor } = openEditor("    indented");
        setCursor(0, 8);
        exec(cursorHomeAction); // from within the text → first non-ws
        expect(editor.viewState.selections[0].active).toEqual({ line: 0, character: 4 });
        exec(cursorHomeAction); // already at first non-ws → column 0
        expect(editor.viewState.selections[0].active).toEqual({ line: 0, character: 0 });
        exec(cursorHomeAction); // back to first non-ws
        expect(editor.viewState.selections[0].active).toEqual({ line: 0, character: 4 });
    });

    it("cursorHomeSelect extends the selection to the first non-whitespace character", () => {
        const { editor, exec, setCursor } = openEditor("    indented");
        setCursor(0, 8);
        exec(cursorHomeSelectAction);
        const sel = editor.viewState.selections[0];
        expect(sel.anchor).toEqual({ line: 0, character: 8 });
        expect(sel.active).toEqual({ line: 0, character: 4 });
    });
});

describe("EditorActions — line start / end (mac Ctrl+A / Ctrl+E)", () => {
    it("ids and titles as in VS Code, no own pc keybindings (mac keybindings live in the delta table)", () => {
        expect([cursorLineStartAction.id, cursorLineStartAction.title]).toEqual([
            "cursorLineStart",
            "Cursor Line Start",
        ]);
        expect([cursorLineEndAction.id, cursorLineEndAction.title]).toEqual(["cursorLineEnd", "Cursor Line End"]);
        expect(cursorLineStartAction.keybinding).toBeUndefined();
        expect(cursorLineEndAction.keybinding).toBeUndefined();
    });

    it("cursorLineStart goes to column 0 past the indentation, cursorLineEnd to the line end", () => {
        const { editor, exec, setCursor } = openEditor("    indented");
        setCursor(0, 8);
        exec(cursorLineStartAction);
        expect(editor.viewState.selections[0].active).toEqual({ line: 0, character: 0 });
        exec(cursorLineEndAction);
        expect(editor.viewState.selections[0].active).toEqual({ line: 0, character: 12 });
    });
});

describe("EditorActions — page navigation", () => {
    it("cursorPageDown moves down by viewportHeight - 1", () => {
        const { editor, exec, setCursor } = openEditor();
        editor.viewState.viewportHeight = 10;
        setCursor(0, 0);
        exec(cursorPageDownAction);
        expect(editor.viewState.selections[0].active.line).toBe(9);
    });

    it("cursorPageUp moves up by viewportHeight - 1", () => {
        const { editor, exec, setCursor } = openEditor();
        editor.viewState.viewportHeight = 10;
        setCursor(20, 0);
        exec(cursorPageUpAction);
        expect(editor.viewState.selections[0].active.line).toBe(11);
    });

    it("cursorPageDownSelect extends selection downward", () => {
        const { editor, exec, setCursor } = openEditor();
        editor.viewState.viewportHeight = 10;
        setCursor(0, 0);
        exec(cursorPageDownSelectAction);
        expect(editor.viewState.selections[0].anchor).toEqual({ line: 0, character: 0 });
        expect(editor.viewState.selections[0].active.line).toBe(9);
    });

    it("cursorPageUpSelect extends selection upward", () => {
        const { editor, exec, setCursor } = openEditor();
        editor.viewState.viewportHeight = 10;
        setCursor(20, 0);
        exec(cursorPageUpSelectAction);
        expect(editor.viewState.selections[0].anchor).toEqual({ line: 20, character: 0 });
        expect(editor.viewState.selections[0].active.line).toBe(11);
    });
});

describe("EditorActions — scroll without moving the cursor", () => {
    it("scrollLineDown increases scrollTop by one", () => {
        const { editor, exec } = openEditor();
        editor.viewState.viewportHeight = 5;
        editor.viewState.scrollTop = 3;
        exec(scrollLineDownAction);
        expect(editor.viewState.scrollTop).toBe(4);
    });

    it("scrollLineUp decreases scrollTop by one", () => {
        const { editor, exec } = openEditor();
        editor.viewState.viewportHeight = 5;
        editor.viewState.scrollTop = 3;
        exec(scrollLineUpAction);
        expect(editor.viewState.scrollTop).toBe(2);
    });
});

/** Upstream `validateConstraint`: an `Error`, not just any thrown value. */
const UPSTREAM_CONSTRAINT_ERROR = new Error(
    "argument does not match one of these constraints: arg instanceof constraint, arg.constructor === constraint, nor constraint(arg) === true",
);

const LONG = Array.from({ length: 200 }, (_, i) => `line ${String(i)}`).join("\n");

/** 200 lines in a 20-row viewport. */
function openLong() {
    const opened = openEditor(LONG);
    opened.editor.viewState.viewportHeight = 20;
    return opened;
}

describe("EditorActions — editorScroll", () => {
    it("scrolls by the unit and the value, the cursor stays", () => {
        const { editor, exec } = openLong();
        exec(editorScrollAction, { to: "down", by: "line", value: 3 });
        expect(editor.viewState.scrollTop).toBe(3);
        exec(editorScrollAction, { to: "down", by: "halfPage" });
        expect(editor.viewState.scrollTop).toBe(13);
        exec(editorScrollAction, { to: "up", by: "page" });
        expect(editor.viewState.scrollTop).toBe(0);
        exec(editorScrollAction, { to: "down", by: "editor" });
        expect(editor.viewState.scrollTop).toBe(180);
        expect(editor.viewState.selections).toEqual([createCursorSelection(0, 0)]);
    });

    it("by defaults to wrappedLine, value to one, and 0 means one", () => {
        const { editor, exec } = openLong();
        editor.viewState.wordWrap = "on";
        editor.viewState.viewportWidth = 4;
        // `line 0` wraps into two rows at width 4: a wrapped line is one row.
        exec(editorScrollAction, { to: "down" });
        expect(editor.viewState.scrollTop).toBe(1);
        exec(editorScrollAction, { to: "down", value: 0 });
        expect(editor.viewState.scrollTop).toBe(2);
    });

    it("a negative value scrolls the other way, a fraction is floored", () => {
        const { editor, exec } = openLong();
        exec(editorScrollAction, { to: "up", by: "line", value: -5 });
        expect(editor.viewState.scrollTop).toBe(5);
        exec(editorScrollAction, { to: "down", by: "line", value: -2.5 });
        expect(editor.viewState.scrollTop).toBe(2);
        exec(editorScrollAction, { to: "down", by: "line", value: 2.9 });
        expect(editor.viewState.scrollTop).toBe(4);
    });

    // The editor keeps three lines around the cursor (`editor.cursorSurroundingLines` in diode).
    it("revealCursor and select move the cursor into the viewport with a selection", () => {
        const { editor, exec } = openLong();
        exec(editorScrollAction, { to: "down", by: "line", value: 10, revealCursor: true, select: true });
        expect(editor.viewState.selections[0]).toMatchObject({
            anchor: { line: 0, character: 0 },
            active: { line: 13 },
        });
    });

    it("revealCursor without select moves a bare cursor", () => {
        const { editor, exec } = openLong();
        exec(editorScrollAction, { to: "down", by: "line", value: 10, revealCursor: true });
        expect(editor.viewState.selections).toEqual([createCursorSelection(13, 0, 0)]);
    });

    it("an unknown direction, an unknown unit or a mismatched pair does nothing", () => {
        const { editor, exec } = openLong();
        editor.viewState.scrollTop = 5;
        for (const args of [
            { to: "sideways" },
            { to: "down", by: "column" },
            { to: "left" },
            { to: "right", by: "line" },
        ]) {
            exec(editorScrollAction, args);
        }
        exec(editorScrollAction);
        expect(editor.viewState.scrollTop).toBe(5);
        expect(editor.viewState.scrollLeft).toBe(0);
    });

    it("rejects arguments that fail upstream's constraint, before scrolling", () => {
        const { editor, exec } = openLong();
        for (const args of [
            null,
            "down",
            {},
            { to: 1 },
            { to: "down", by: 1 },
            { to: "down", value: "3" },
            { to: "down", revealCursor: "yes" },
        ]) {
            expect(() => {
                exec(editorScrollAction, args);
            }).toThrow(UPSTREAM_CONSTRAINT_ERROR);
        }
        expect(editor.viewState.scrollTop).toBe(0);
    });

    it("left and right scroll by columns, clamped to the widest line", () => {
        const { editor, exec } = openEditor(["x".repeat(100), "short"].join("\n"));
        editor.viewState.viewportWidth = 40;
        exec(editorScrollAction, { to: "down", by: "column", value: 10 });
        expect(editor.viewState.scrollLeft).toBe(0);
        exec(editorScrollAction, { to: "right", by: "column", value: 10 });
        expect(editor.viewState.scrollLeft).toBe(10);
        // Left and right take only columns.
        exec(editorScrollAction, { to: "left" });
        exec(editorScrollAction, { to: "left", by: "line" });
        expect(editor.viewState.scrollLeft).toBe(10);
        exec(editorScrollAction, { to: "left", by: "column", value: 4 });
        expect(editor.viewState.scrollLeft).toBe(6);
        exec(editorScrollAction, { to: "left", by: "column", value: 50 });
        expect(editor.viewState.scrollLeft).toBe(0);
        exec(editorScrollAction, { to: "right", by: "column", value: 500 });
        expect(editor.viewState.scrollLeft).toBe(60);
    });

    // Upstream `EditorScroll_.parse`: an unknown `by` falls back to `wrappedLine`.
    it("an unknown unit scrolls by one wrapped line, as upstream", () => {
        const { editor, exec } = openLong();
        editor.viewState.scrollTop = 5;
        exec(editorScrollAction, { to: "down", by: "furlong" });
        expect(editor.viewState.scrollTop).toBe(6);
        exec(editorScrollAction, { to: "up", by: "furlong", value: 3 });
        expect(editor.viewState.scrollTop).toBe(3);
    });

    // Upstream counts from the first completely visible row's model line: from the middle of a
    // wrapped line one `line` down puts the next document line at the top.
    it("by line from the middle of a wrapped line goes to the next document line", () => {
        const long = Array.from({ length: 30 }, (_, i) => `word${String(i)}`).join(" ");
        const { editor, exec } = openEditor(
            ["l0", long, ...Array.from({ length: 100 }, (_, i) => `l${String(i + 2)}`)].join("\n"),
        );
        editor.viewState.viewportHeight = 10;
        editor.viewState.viewportWidth = 20;
        editor.viewState.wordWrap = "on";
        exec(revealLineAction, { lineNumber: 2, at: "top" });
        const line2Top = editor.viewState.scrollTop;
        expect(line2Top).toBeGreaterThan(3);
        // The second row of the wrapped line 1 at the top.
        editor.viewState.scrollTop = 2;
        exec(editorScrollAction, { to: "down", by: "line", value: 1 });
        expect(editor.viewState.scrollTop).toBe(line2Top);
    });

    it("without an editor does nothing", () => {
        const commands = new CommandRegistry();
        const accessor = new Container();
        accessor.bind(EditorServiceDIToken, () => createGroup());
        registerAction(commands, new KeybindingRegistry(), accessor, editorScrollAction);
        registerAction(commands, new KeybindingRegistry(), accessor, revealLineAction);
        expect(() => commands.execute("editorScroll", { to: "down" })).not.toThrow();
        expect(() => commands.execute("revealLine", { lineNumber: 3 })).not.toThrow();
        for (const action of [scrollLineUpAction, scrollLineDownAction]) {
            registerAction(commands, new KeybindingRegistry(), accessor, action);
            expect(() => commands.execute(action.id)).not.toThrow();
        }
    });

    it("hidden from the palette, with no default key, as upstream", () => {
        for (const action of [editorScrollAction, revealLineAction]) {
            expect(action.keybinding).toBeUndefined();
            expect(action.menus).toEqual([{ menuId: MenuId.CommandPalette, when: "false" }]);
        }
    });
});

describe("EditorActions — revealLine", () => {
    it("lineNumber is 0-based: line 99 goes to the center, the cursor stays", () => {
        const { editor, exec } = openLong();
        exec(revealLineAction, { lineNumber: 99, at: "center" });
        expect(editor.viewState.scrollTop).toBe(89);
        expect(editor.viewState.selections).toEqual([createCursorSelection(0, 0)]);
    });

    it("top and bottom; anything else scrolls just enough", () => {
        const { editor, exec } = openLong();
        exec(revealLineAction, { lineNumber: 49, at: "top" });
        expect(editor.viewState.scrollTop).toBe(49);
        exec(revealLineAction, { lineNumber: 49, at: "bottom" });
        expect(editor.viewState.scrollTop).toBe(30);
        exec(revealLineAction, { lineNumber: 60, at: "middle" });
        expect(editor.viewState.scrollTop).toBe(41);
        exec(revealLineAction, { lineNumber: 70 });
        expect(editor.viewState.scrollTop).toBe(51);
    });

    it("takes a numeric string, clamps to the document and ignores a non-number", () => {
        const { editor, exec } = openLong();
        exec(revealLineAction, { lineNumber: "50", at: "top" });
        expect(editor.viewState.scrollTop).toBe(50);
        exec(revealLineAction, { lineNumber: "many", at: "top" });
        expect(editor.viewState.scrollTop).toBe(50);
        exec(revealLineAction, { lineNumber: -4, at: "top" });
        expect(editor.viewState.scrollTop).toBe(0);
        exec(revealLineAction, { lineNumber: 1000, at: "bottom" });
        expect(editor.viewState.scrollTop).toBe(180);
        exec(revealLineAction, { lineNumber: 20.7, at: "top" });
        expect(editor.viewState.scrollTop).toBe(20);
    });

    it("without arguments reveals the first line", () => {
        const { editor, exec } = openLong();
        editor.viewState.scrollTop = 30;
        exec(revealLineAction);
        expect(editor.viewState.scrollTop).toBe(0);
    });

    it("rejects arguments that fail upstream's constraint", () => {
        const { editor, exec } = openLong();
        for (const args of [null, 5, {}, { lineNumber: true }, { lineNumber: 5, at: 1 }]) {
            expect(() => {
                exec(revealLineAction, args);
            }).toThrow(UPSTREAM_CONSTRAINT_ERROR);
        }
        expect(editor.viewState.scrollTop).toBe(0);
    });
});

describe("EditorActions — cursorMove", () => {
    it("moves every cursor by the unit and the value, select extends", () => {
        const { editor, exec } = openLong();
        editor.viewState.selections = [createCursorSelection(1, 2), createCursorSelection(5, 0)];
        exec(cursorMoveAction, { to: "down", by: "line", value: 3 });
        expect(editor.viewState.selections.map((sel) => sel.active)).toEqual([
            { line: 4, character: 2 },
            { line: 8, character: 0 },
        ]);
        exec(cursorMoveAction, { to: "right", value: 2, select: true });
        expect(editor.viewState.selections[0]).toMatchObject({
            anchor: { line: 4, character: 2 },
            active: { line: 4, character: 4 },
        });
    });

    it("value defaults to one, 0 and NaN mean one, a fraction is cut off", () => {
        const { editor, exec } = openLong();
        exec(cursorMoveAction, { to: "down" });
        exec(cursorMoveAction, { to: "down", value: 0 });
        exec(cursorMoveAction, { to: "down", value: Number.NaN });
        expect(editor.viewState.primaryCursorLine).toBe(3);
        exec(cursorMoveAction, { to: "down", value: 2.9 });
        expect(editor.viewState.primaryCursorLine).toBe(5);
        exec(cursorMoveAction, { to: "down", value: -1.5 });
        expect(editor.viewState.primaryCursorLine).toBe(4);
    });

    it("an unknown unit is the default for the direction: document lines under wrap", () => {
        const { editor, exec } = openEditor(["x".repeat(30), "second", "third"].join("\n"));
        editor.viewState.viewportWidth = 10;
        editor.viewState.wordWrap = "on";
        exec(cursorMoveAction, { to: "down", by: "furlong" });
        expect(editor.viewState.selections[0].active).toEqual({ line: 1, character: 0 });
        exec(cursorMoveAction, { to: "up", by: "wrappedLine" });
        expect(editor.viewState.selections[0].active).toEqual({ line: 0, character: 20 });
    });

    it("an unknown direction or no argument does nothing", () => {
        const { editor, exec } = openLong();
        editor.viewState.selections = [createCursorSelection(5, 1)];
        exec(cursorMoveAction, { to: "sideways" });
        exec(cursorMoveAction);
        expect(editor.viewState.selections).toEqual([createCursorSelection(5, 1)]);
    });

    it("rejects arguments that fail upstream's constraint, the cursors stay", () => {
        const { editor, exec } = openLong();
        editor.viewState.selections = [createCursorSelection(5, 1)];
        for (const args of [
            null,
            "down",
            {},
            { to: 1 },
            { to: "down", by: 1 },
            { to: "down", value: "3" },
            { to: "down", select: "yes" },
            { to: "down", noHistory: 1 },
        ]) {
            expect(() => {
                exec(cursorMoveAction, args);
            }).toThrow(UPSTREAM_CONSTRAINT_ERROR);
        }
        expect(editor.viewState.selections).toEqual([createCursorSelection(5, 1)]);
    });

    it("viewPortCenter puts the cursor in the middle of the window", () => {
        const { editor, exec } = openLong();
        editor.viewState.scrollTop = 40;
        exec(cursorMoveAction, { to: "viewPortCenter", by: "line" });
        expect(editor.viewState.primaryCursorLine).toBe(50);
        expect(editor.viewState.scrollTop).toBe(40);
    });

    function withHistory(restorable: { canRestore: boolean }) {
        const opened = openLong();
        const { ctrl, editor } = opened;
        const history = new HistoryService(
            {
                getActiveEditor: () => editor,
                openUri: () => undefined,
                canRestore: () => restorable.canRestore,
                onActiveEditorChanged: () => ({ dispose: () => undefined }),
                onDidChangeActiveEditorSelection: (listener) =>
                    editor.viewState.onDidChangeCursorPosition(() => {
                        listener(editor);
                    }),
            },
            { activeGroup: { id: 1, getPanes: () => [] }, groups: [], focusGroup: () => undefined },
        );
        const commands = new CommandRegistry();
        const accessor = new Container();
        accessor.bind(EditorServiceDIToken, () => ctrl);
        accessor.bind(HistoryServiceDIToken, () => history);
        registerAction(commands, new KeybindingRegistry(), accessor, cursorMoveAction);
        return { editor, history, commands };
    }

    it("noHistory keeps the move out of Go Back", () => {
        const { editor, history, commands } = withHistory({ canRestore: true });
        commands.execute("cursorMove", { to: "down", value: 50 });
        commands.execute("cursorMove", { to: "down", value: 30, noHistory: true });
        expect(history.getEntries().map((entry) => entry.line)).toEqual([0, 80]);
        // The moves after it are recorded again.
        commands.execute("cursorMove", { to: "down", value: 50, noHistory: false });
        expect(history.getEntries().map((entry) => entry.line)).toEqual([0, 80, 130]);
        history.goBack();
        history.goBack();
        expect(editor.viewState.primaryCursorLine).toBe(0);
    });

    it("noHistory in an editor that history cannot restore records nothing", () => {
        const restorable = { canRestore: true };
        const { editor, history, commands } = withHistory(restorable);
        restorable.canRestore = false;
        commands.execute("cursorMove", { to: "down", value: 50, noHistory: true });
        expect(editor.viewState.primaryCursorLine).toBe(50);
        expect(history.getEntries().map((entry) => entry.line)).toEqual([0]);
    });

    it("without an editor does nothing", () => {
        const commands = new CommandRegistry();
        const accessor = new Container();
        accessor.bind(EditorServiceDIToken, () => createGroup());
        registerAction(commands, new KeybindingRegistry(), accessor, cursorMoveAction);
        expect(() => commands.execute("cursorMove", { to: "down", noHistory: true })).not.toThrow();
    });

    it("hidden from the palette, with no default key, as upstream", () => {
        expect(cursorMoveAction.keybinding).toBeUndefined();
        expect(cursorMoveAction.menus).toEqual([{ menuId: MenuId.CommandPalette, when: "false" }]);
    });
});

describe("EditorActions — View: Toggle Word Wrap", () => {
    it("the command toggles word wrap of the active editor back and forth", () => {
        const { editor, exec } = openEditor();
        expect(editor.viewState.wordWrap).toBe("off");
        exec(toggleWordWrapAction);
        expect(editor.viewState.wordWrap).toBe("on");
        exec(toggleWordWrapAction);
        expect(editor.viewState.wordWrap).toBe("off");
    });

    it("command metadata: id, command palette title and the Alt+Z keybinding", () => {
        expect(toggleWordWrapAction.id).toBe("editor.action.toggleWordWrap");
        expect(toggleWordWrapAction.title).toBe("View: Toggle Word Wrap");
        expect(toggleWordWrapAction.keybinding).toEqual(parseKeybinding("alt+z"));
    });
});

describe("EditorActions — toggle inlay hints", () => {
    it("command metadata: our id, the palette title, focus gate, no default key", () => {
        expect(toggleInlayHintsAction.id).toBe("diode.editor.inlayHints.toggle");
        expect(toggleInlayHintsAction.title).toBe("Toggle Inlay Hints");
        expect(toggleInlayHintsAction.when).toBe("textInputFocus");
        expect(toggleInlayHintsAction.keybinding).toBeUndefined();
    });

    it("hides the hints of the active editor and shows them back", () => {
        const { editor, exec } = openEditor();
        const spy = vi.spyOn(editor, "setInlayHints");
        exec(toggleInlayHintsAction);
        expect(spy.mock.lastCall?.[0].enabled).toBe(false);
        exec(toggleInlayHintsAction);
        expect(spy.mock.lastCall?.[0].enabled).toBe(true);
    });
});

describe("EditorActions — no active editor is a safe no-op", () => {
    it("does not throw when the group has no open editor", () => {
        const ctrl = createGroup();
        const commands = new CommandRegistry();
        const keybindings = new KeybindingRegistry();
        const accessor = new Container();
        accessor.bind(EditorServiceDIToken, () => ctrl);
        for (const action of [cursorRightAction, cursorLineStartAction, cursorLineEndAction, toggleInlayHintsAction]) {
            registerAction(commands, keybindings, accessor, action);
            expect(() => commands.execute(action.id)).not.toThrow();
        }
    });
});

describe("EditorActions — show lenses of the current line", () => {
    const RUN = { id: "cmd.run", title: "Run", arguments: [1] };

    function setup(commandsAtLine: readonly CodeLensCommand[], pick: (items: readonly unknown[]) => unknown) {
        const picks = commandsAtLine.map((command) => ({ label: command.title, command }));
        const { ctrl, editor } = openEditor();
        const lines: number[] = [];
        vi.spyOn(editor, "getCodeLensPicksAtLine").mockImplementation((line) => {
            lines.push(line);
            return Promise.resolve(picks);
        });
        const quickPick = vi.fn((options: { items: readonly unknown[] }) => Promise.resolve(pick(options.items)));
        const commands = new CommandRegistry();
        const handler = vi.fn();
        commands.register("cmd.run", handler);
        const accessor = new Container();
        accessor.bind(EditorServiceDIToken, () => ctrl);
        accessor.bind(QuickInputServiceDIToken, () => ({ quickPick }) as never);
        accessor.bind(CommandRegistryDIToken, () => commands);
        accessor.bind(NotificationServiceDIToken, () => ({ show: vi.fn() }) as never);
        return { editor, lines, quickPick, handler, accessor };
    }

    it("command metadata as upstream: id, title, gate, no key", () => {
        expect(showLensesInCurrentLineAction.id).toBe("codelens.showLensesInCurrentLine");
        expect(showLensesInCurrentLineAction.title).toBe("Show CodeLens Commands for Current Line");
        expect(showLensesInCurrentLineAction.when).toBe("textInputFocus && editorHasCodeLensProvider");
        expect(showLensesInCurrentLineAction.keybinding).toBeUndefined();
    });

    it("offers the titles of the caret line and runs the picked command with its arguments", async () => {
        const { editor, lines, quickPick, handler, accessor } = setup([RUN], (items) => items[0]);
        editor.viewState.goToPosition(1, 0);
        await showLensesInCurrentLineAction.run(accessor);
        expect(lines).toEqual([1]);
        expect(quickPick).toHaveBeenCalledWith({
            placeholder: "Select a command",
            items: [{ label: "Run", command: RUN }],
        });
        expect(handler).toHaveBeenCalledWith(1);
    });

    it("no lenses: no picker", async () => {
        const { quickPick, accessor } = setup([], () => undefined);
        await showLensesInCurrentLineAction.run(accessor);
        expect(quickPick).not.toHaveBeenCalled();
    });

    it("the picker dismissed: nothing runs", async () => {
        const { handler, accessor } = setup([RUN], () => undefined);
        await showLensesInCurrentLineAction.run(accessor);
        expect(handler).not.toHaveBeenCalled();
    });

    it("no active editor: a safe no-op", async () => {
        const accessor = new Container();
        accessor.bind(EditorServiceDIToken, () => createGroup());
        await expect(showLensesInCurrentLineAction.run(accessor)).resolves.toBeUndefined();
    });
});
