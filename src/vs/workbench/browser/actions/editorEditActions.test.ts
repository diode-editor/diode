import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createTempWorkspace, type ITempWorkspace } from "../../../../TestUtils/TempWorkspace.ts";
import { createTestActiveEditorService } from "../../../../TestUtils/testActiveEditorService.ts";
import { createTestEditorContextMenuController } from "../../../../TestUtils/testEditorContextMenu.ts";
import { createEditorPane } from "../../../../TestUtils/TextEditorPaneFactory.ts";
import { Uri } from "../../../base/common/uri.ts";
import { createRange } from "../../../editor/common/core/iRange.ts";
import { createCursorSelection, createSelection } from "../../../editor/common/core/iSelection.ts";
import { createInsertEdit, createTextEdit } from "../../../editor/common/core/iTextEdit.ts";
import { LanguageFeatureRegistry } from "../../../editor/common/languageFeatureRegistry.ts";
import type { OnTypeFormattingEditProvider } from "../../../editor/common/languages/iFormattingSource.ts";
import { NULL_LANGUAGE_SERVICE } from "../../../editor/common/languages/iLanguageService.ts";
import { NULL_TOKEN_STYLE_RESOLVER } from "../../../editor/common/languages/iTokenStyleResolver.ts";
import { TokenizationRegistry } from "../../../editor/common/languages/tokenizationRegistry.ts";
import { FormatOnTypeController } from "../../../editor/contrib/format/browser/formatOnType.ts";
import type { CommandAction } from "../../../platform/actions/common/commandAction.ts";
import { registerAction } from "../../../platform/actions/common/commandAction.ts";
import { CommandRegistry } from "../../../platform/commands/common/commandRegistry.ts";
import { NULL_CONFIGURATION_SERVICE } from "../../../platform/configuration/common/nullConfigurationService.ts";
import { NULL_FILE_WATCHER } from "../../../platform/files/common/iFileWatcher.ts";
import { Container } from "../../../platform/instantiation/common/diContainer.ts";
import { KeybindingRegistry, parseKeybinding } from "../../../platform/keybinding/common/keybindingRegistry.ts";
import { NULL_LOG_SERVICE } from "../../../platform/log/common/nullLogService.ts";
import { WorkbenchTheme } from "../../../platform/theme/common/workbenchTheme.ts";
import { UndoRedoService } from "../../../platform/undoRedo/common/undoRedoService.ts";
import { EditorService } from "../../services/editor/browser/editorService.ts";
import { EditorServiceDIToken } from "../../services/editor/common/editorService.ts";
import { darkPlusTheme } from "../../services/themes/common/themes/darkPlus.ts";
import { ThemeService } from "../../services/themes/common/themeService.ts";

import { cursorLeftAction } from "./editorActions.ts";
import {
    deleteAllLeftAction,
    deleteLeftAction,
    deleteRightAction,
    deleteWordLeftAction,
    deleteWordRightAction,
    indentLinesAction,
    insertLineAfterAction,
    insertLineBeforeAction,
    outdentLinesAction,
    redoAction,
    selectAllAction,
    tabAction,
    typeAction,
    undoAction,
} from "./editorEditActions.ts";

let ws: ITempWorkspace;

function openEditor(content: string) {
    const editor = createEditorPane();
    editor.openFile(Uri.file(ws.writeFile("doc.txt", content)));
    const ctrl = createTestActiveEditorService(editor);

    const commands = new CommandRegistry();
    const keybindings = new KeybindingRegistry();
    const accessor = new Container();
    accessor.bind(EditorServiceDIToken, () => ctrl);

    function exec(action: CommandAction): void {
        registerAction(commands, keybindings, accessor, action);
        commands.execute(action.id);
    }
    return { ctrl, editor, exec };
}

beforeEach(() => {
    ws = createTempWorkspace({ prefix: "diode-editor-edit-actions-" });
});
afterEach(() => {
    ws.dispose();
});

describe("EditorEditActions — deletion mutates the real document", () => {
    it("deleteLeft removes the character before the cursor", () => {
        const { editor, exec } = openEditor("hello world");
        editor.viewState.selections = [createCursorSelection(0, 5)];
        exec(deleteLeftAction);
        expect(editor.getText()).toBe("hell world");
        expect(editor.viewState.selections[0].active).toEqual({ line: 0, character: 4 });
    });

    it("deleteRight removes the character after the cursor", () => {
        const { editor, exec } = openEditor("hello world");
        editor.viewState.selections = [createCursorSelection(0, 5)];
        exec(deleteRightAction);
        expect(editor.getText()).toBe("helloworld");
        expect(editor.viewState.selections[0].active).toEqual({ line: 0, character: 5 });
    });

    it("deleteWordLeft removes the word before the cursor", () => {
        const { editor, exec } = openEditor("hello world");
        editor.viewState.selections = [createCursorSelection(0, 11)];
        exec(deleteWordLeftAction);
        expect(editor.getText()).toBe("hello ");
    });

    it("deleteWordRight removes the word after the cursor", () => {
        const { editor, exec } = openEditor("hello world");
        editor.viewState.selections = [createCursorSelection(0, 0)];
        exec(deleteWordRightAction);
        expect(editor.getText()).toBe("world");
    });

    it("redo: Cmd/Ctrl+Shift+Z and Ctrl+Y — the upstream primary redo on pc", () => {
        expect(redoAction.keybinding).toEqual(parseKeybinding("mod+shift+z"));
        expect(redoAction.keybindings).toEqual([parseKeybinding("ctrl+y")]);
    });

    it("deleteAllLeft: id/title as in VS Code, no pc keybinding", () => {
        expect([deleteAllLeftAction.id, deleteAllLeftAction.title]).toEqual(["deleteAllLeft", "Delete All Left"]);
        expect(deleteAllLeftAction.keybinding).toBeUndefined();
        expect(deleteAllLeftAction.when).toBe("textInputFocus && !editorReadonly");
    });

    it("deleteAllLeft removes everything before the cursor, indent included", () => {
        const { editor, exec } = openEditor("    hello world");
        editor.viewState.selections = [createCursorSelection(0, 9)];
        exec(deleteAllLeftAction);
        expect(editor.getText()).toBe(" world");
    });

    it("delete actions are safe no-ops without an active editor", () => {
        const ctrl = createTestActiveEditorService(null);
        const commands = new CommandRegistry();
        const accessor = new Container();
        accessor.bind(EditorServiceDIToken, () => ctrl);
        for (const action of [
            deleteLeftAction,
            deleteRightAction,
            deleteWordLeftAction,
            deleteWordRightAction,
            deleteAllLeftAction,
            tabAction,
            indentLinesAction,
            insertLineAfterAction,
            insertLineBeforeAction,
            outdentLinesAction,
        ]) {
            registerAction(commands, new KeybindingRegistry(), accessor, action);
            expect(() => commands.execute(action.id)).not.toThrow();
        }
    });

    it("deleteWordLeft / deleteWordRight are no-ops at the document edges", () => {
        const { editor, exec } = openEditor("word");
        editor.viewState.selections = [createCursorSelection(0, 0)];
        exec(deleteWordLeftAction);
        expect(editor.getText()).toBe("word");

        editor.viewState.selections = [createCursorSelection(0, 4)];
        exec(deleteWordRightAction);
        expect(editor.getText()).toBe("word");
    });
});

describe("EditorEditActions — an edit without an undo stop before it (Auto Rename Tag after each key)", () => {
    /** The extension's edit: the end of the last line, no stop on either side. */
    const extensionEdit = (editor: ReturnType<typeof openEditor>["editor"]): void => {
        const lines = editor.getText().split("\n");
        const end = createInsertEdit(lines.length - 1, lines[lines.length - 1].length, "!");
        editor.applyExternalEdits([end], "extension edit", undefined, {
            undoStopBefore: false,
            undoStopAfter: false,
        });
    };

    it("joins the step of a typed character, Enter or a deleted character: one undo takes back both", () => {
        for (const key of ["x", "\n", "deleteLeft", "deleteRight"] as const) {
            const { editor, exec } = openEditor("ab cd");
            editor.viewState.selections = [createCursorSelection(0, 2)];
            if (key === "x" || key === "\n") editor.typeText(key);
            else exec(key === "deleteLeft" ? deleteLeftAction : deleteRightAction);
            extensionEdit(editor);
            editor.undo();
            expect(editor.getText(), key).toBe("ab cd");
        }
    });

    it("does not join a word deletion: upstream closes that step", () => {
        const { editor, exec } = openEditor("ab cd");
        editor.viewState.selections = [createCursorSelection(0, 2)];
        exec(deleteWordLeftAction);
        extensionEdit(editor);
        editor.undo();
        expect(editor.getText()).toBe(" cd");
    });

    it("does not join a typed character once the cursor moved: upstream cursor moves push an undo stop", () => {
        const { editor, exec } = openEditor("ab cd");
        editor.viewState.selections = [createCursorSelection(0, 2)];
        editor.typeText("x");
        exec(cursorLeftAction);
        extensionEdit(editor);
        editor.undo();
        expect(editor.getText()).toBe("abx cd");
    });
});

describe("EditorEditActions — indent / outdent", () => {
    it("tab inserts at a collapsed cursor, in the middle of the line too", () => {
        const { editor, exec } = openEditor("hello");
        editor.viewState.selections = [createCursorSelection(0, 2)];
        exec(tabAction);
        expect(editor.getText()).toBe("he\tllo");
    });

    it("tab adds a level to every line of a multi-line selection", () => {
        const { editor, exec } = openEditor("aa\nbb");
        editor.viewState.selections = [createSelection(0, 0, 1, 2)];
        exec(tabAction);
        expect(editor.getText()).toBe("\taa\n\tbb");
    });

    it("tab is one undo step", () => {
        const { editor, exec } = openEditor("hello");
        editor.viewState.selections = [createCursorSelection(0, 2)];
        exec(tabAction);
        exec(undoAction);
        expect(editor.getText()).toBe("hello");
    });

    it("indentLines indents the whole line from a collapsed cursor in the middle of it", () => {
        const { editor, exec } = openEditor("hello");
        editor.viewState.selections = [createCursorSelection(0, 2)];
        exec(indentLinesAction);
        expect(editor.getText()).toBe("\thello");
    });

    it("insertLineAfter opens a line below from the middle of a line and puts the caret there", () => {
        const { editor, exec } = openEditor("hello\nworld");
        editor.viewState.selections = [createCursorSelection(0, 2)];
        exec(insertLineAfterAction);
        expect(editor.getText()).toBe("hello\n\nworld");
        expect(editor.viewState.selections[0].active).toEqual({ line: 1, character: 0 });
    });

    it("insertLineAfter opens one line for two carets on the same line, and one per other line", () => {
        const { editor, exec } = openEditor("aa\nbb");
        editor.viewState.selections = [
            createCursorSelection(0, 0),
            createCursorSelection(0, 1),
            createCursorSelection(1, 1),
        ];
        exec(insertLineAfterAction);
        expect(editor.getText()).toBe("aa\n\nbb\n");
    });

    it("insertLineBefore opens a line above with the indentation of the caret's line, the caret at its end", () => {
        const { editor, exec } = openEditor("a\n    b(c)\nd");
        editor.viewState.selections = [createCursorSelection(1, 6)];
        exec(insertLineBeforeAction);
        expect(editor.getText()).toBe("a\n    \n    b(c)\nd");
        expect(editor.viewState.selections.map((s) => s.active)).toEqual([{ line: 1, character: 4 }]);
    });

    it("insertLineBefore on the first line makes the new line the first one", () => {
        const { editor, exec } = openEditor("\thello");
        editor.viewState.selections = [createCursorSelection(0, 3)];
        exec(insertLineBeforeAction);
        expect(editor.getText()).toBe("\t\n\thello");
        expect(editor.viewState.selections.map((s) => s.active)).toEqual([{ line: 0, character: 1 }]);
    });

    it("insertLineBefore opens one line per caret line, each caret on its own new line, one undo takes all back", () => {
        const { editor, exec } = openEditor("aa\n  bb\ncc");
        editor.viewState.selections = [
            createCursorSelection(0, 0),
            createCursorSelection(0, 1),
            createCursorSelection(1, 3),
            createCursorSelection(2, 2),
        ];
        exec(insertLineBeforeAction);
        expect(editor.getText()).toBe("\naa\n  \n  bb\n\ncc");
        expect(editor.viewState.selections.map((s) => s.active)).toEqual([
            { line: 0, character: 0 },
            { line: 2, character: 2 },
            { line: 4, character: 0 },
        ]);
        exec(undoAction);
        expect(editor.getText()).toBe("aa\n  bb\ncc");
    });

    it("insertLineBefore does not touch a read-only editor", () => {
        const { editor, exec } = openEditor("hello");
        editor.viewState.readOnly = true;
        exec(insertLineBeforeAction);
        expect(editor.getText()).toBe("hello");
    });

    it("insertLineAfter does not touch a read-only editor", () => {
        const { editor, exec } = openEditor("hello");
        editor.viewState.readOnly = true;
        exec(insertLineAfterAction);
        expect(editor.getText()).toBe("hello");
    });

    it("insertLineAfter is not typing: a format on type provider with a newline trigger leaves the text alone", async () => {
        const { editor, exec } = openEditor("hello\nworld");
        const providers = new LanguageFeatureRegistry<OnTypeFormattingEditProvider>();
        providers.register("*", {
            triggerCharacters: ["\n"],
            provideOnTypeFormattingEdits: () =>
                Promise.resolve([createTextEdit(createRange(0, 0, 0, 0), "FORMATTED ")]),
        });
        const controller = new FormatOnTypeController(editor, { providers, isSettingEnabled: () => true });
        editor.viewState.selections = [createCursorSelection(0, 2)];

        exec(insertLineAfterAction);
        await new Promise((resolve) => setImmediate(resolve));

        expect(editor.getText()).toBe("hello\n\nworld");
        controller.dispose();
    });

    it("indentLines prepends indent to every line of a multi-line selection", () => {
        const { editor, exec } = openEditor("aa\nbb");
        editor.viewState.selections = [createSelection(0, 0, 1, 2)];
        exec(indentLinesAction);
        expect(editor.getText()).toBe("\taa\n\tbb");
    });

    it("outdentLines removes one indent level from the cursor's line", () => {
        const { editor, exec } = openEditor("\thello");
        editor.viewState.selections = [createCursorSelection(0, 3)];
        exec(outdentLinesAction);
        expect(editor.getText()).toBe("hello");
    });

    it("outdentLines is a safe no-op on an unindented line", () => {
        const { editor, exec } = openEditor("hello");
        editor.viewState.selections = [createCursorSelection(0, 0)];
        exec(outdentLinesAction);
        expect(editor.getText()).toBe("hello");
    });

    it("outdent then undo restores the removed indentation", () => {
        const { editor, exec } = openEditor("\thello");
        editor.viewState.selections = [createCursorSelection(0, 3)];
        exec(outdentLinesAction);
        expect(editor.getText()).toBe("hello");
        exec(undoAction);
        expect(editor.getText()).toBe("\thello");
    });
});

describe("EditorEditActions — undo / redo round-trip", () => {
    it("undo restores deleted text and redo re-applies it", () => {
        const { editor, exec } = openEditor("hello world");
        editor.viewState.selections = [createCursorSelection(0, 5)];

        exec(deleteLeftAction);
        expect(editor.getText()).toBe("hell world");

        exec(undoAction);
        expect(editor.getText()).toBe("hello world");

        exec(redoAction);
        expect(editor.getText()).toBe("hell world");
    });
});

describe("EditorEditActions — selectAll", () => {
    it("selects the entire document", () => {
        const { editor, exec } = openEditor("hello\nworld!");
        editor.viewState.selections = [createCursorSelection(0, 0)];

        exec(selectAllAction);

        const sel = editor.viewState.selections[0];
        expect(sel.anchor).toEqual({ line: 0, character: 0 });
        expect(sel.active).toEqual({ line: 1, character: "world!".length });
        expect(editor.viewState.getSelectedText()).toBe("hello\nworld!");
    });

    it("makes a real selection that deleteLeft then removes wholesale", () => {
        const { editor, exec } = openEditor("hello world");
        editor.viewState.selections = [createSelection(0, 0, 0, 11)];
        exec(deleteLeftAction);
        expect(editor.getText()).toBe("");
    });
});

describe("EditorEditActions — type", () => {
    function accessorWith(editor: { typeText(text: string): void } | undefined) {
        const accessor = new Container();
        accessor.bind(EditorServiceDIToken, () => ({ getActiveEditor: () => editor }) as never);
        return accessor;
    }

    it("hands the text to the active editor", () => {
        const typed: string[] = [];
        typeAction.run(accessorWith({ typeText: (text) => typed.push(text) }), { text: "x" });
        expect(typed).toEqual(["x"]);
    });

    it("without an active editor does nothing", () => {
        expect(() => typeAction.run(accessorWith(undefined), { text: "x" })).not.toThrow();
    });

    it.each([[undefined], [null], [{}], [{ text: 1 }]])("without a text (%j) does nothing", (args) => {
        const typed: string[] = [];
        typeAction.run(accessorWith({ typeText: (text) => typed.push(text) }), args);
        expect(typed).toEqual([]);
    });
});
