import { Size } from "@tuidom/core/common/geometryPromitives";
import { TUIContextMenuEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";
import type { MenuItemEntry, PopupMenuElement } from "@tuidom/elements/menu/popupMenuElement";
import { ScrollBarDecorator } from "@tuidom/elements/scrollbar/scrollContainerElement";
import { describe, expect, it } from "vitest";

import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { MenuRegistry } from "../../../../platform/actions/common/menuRegistry.ts";
import { MenuService } from "../../../../platform/actions/common/menuService.ts";
import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { ContextMenuService } from "../../../../platform/contextview/browser/contextMenuService.ts";
import { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { MENU_CONTRIBUTIONS } from "../../../../workbench/workbench.common.main.ts";
import { EditorElement } from "../../../browser/editorElement.ts";
import { createSelection } from "../../../common/core/iSelection.ts";
import { TextDocument } from "../../../common/model/textDocument.ts";
import { EditorViewState } from "../../../common/viewModel/editorViewState.ts";

import { ContextMenuController } from "./contextMenuController.ts";

interface ISetup {
    app: TestApp;
    editor: EditorElement;
    view: ScrollBarDecorator;
    executed: string[];
}

function setup(text = "hello world\nsecond line", configuration?: IConfigurationService): ISetup {
    const doc = new TextDocument(text);
    const editor = new EditorElement(new EditorViewState(doc));
    editor.focusable = true;
    const view = new ScrollBarDecorator(editor);
    const app = TestApp.createWithContent(view, new Size(50, 12));

    const commands = new CommandRegistry();
    const executed: string[] = [];
    for (const [id, title] of [
        ["editor.action.clipboardCopyAction", "Copy"],
        ["editor.action.clipboardCutAction", "Cut"],
        ["editor.action.clipboardPasteAction", "Paste"],
        ["undo", "Undo"],
    ] as const) {
        commands.register(id, () => executed.push(id), title);
    }
    const contextMenuService = new ContextMenuService(
        new MenuService(
            new MenuRegistry(commands, new KeybindingRegistry(), new ContextKeyService(), MENU_CONTRIBUTIONS),
        ),
    );
    const controller = new ContextMenuController(contextMenuService, configuration ?? createTestConfigurationService());
    controller.attach(view, { uri: Uri.file("/repo/b/app.ts"), languageId: "typescript" });

    return { app, editor, view, executed };
}

function rightClick(app: TestApp, editor: EditorElement, localX: number, localY: number): void {
    const x = editor.globalPosition.x + localX + 1; // MouseToken 1-based
    const y = editor.globalPosition.y + localY + 1;
    const token = (action: MouseToken["action"]): MouseToken => ({
        kind: "mouse",
        button: "right",
        action,
        x,
        y,
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        raw: "",
    });
    app.backend.simulateMouse(token("press"));
    app.backend.simulateMouse(token("release"));
}

function keyboardTrigger(editor: EditorElement): void {
    editor.dispatchEvent(
        new TUIContextMenuEvent({
            trigger: "keyboard",
            button: "none",
            screenX: editor.globalPosition.x,
            screenY: editor.globalPosition.y,
            localX: 0,
            localY: 0,
        }),
    );
}

function openPopup(app: TestApp): PopupMenuElement | null {
    const items = app.root.overlayLayer.getItems();
    return items.length > 0 ? (items[items.length - 1].element as PopupMenuElement) : null;
}

const GUTTER = 6; // gutter of a two-line document: 2 padding + line number + fold margin

describe("editor/contrib/contextmenu — ContextMenuController", () => {
    it("opens the EditorContext menu on right press+release and focuses the editor", () => {
        const { app, editor } = setup();

        rightClick(app, editor, GUTTER + 2, 0);

        const popup = openPopup(app);
        expect(popup).not.toBeNull();
        // Language feature items are gated by `editorHas*Provider` keys, and there are no providers here.
        expect(popup?.entries.map((e) => (e.type === "separator" ? "─" : e.label))).toEqual([
            "Change All Occurrences",
            "─",
            "Cut",
            "Copy",
            "Paste",
            "─",
            "Command Palette...",
        ]);
        expect(editor.isFocused).toBe(false); // focus is on the popup, returns on close
    });

    it("moves the caret to the click position when it is outside the selection", () => {
        const { app, editor } = setup();

        rightClick(app, editor, GUTTER + 6, 1);

        expect(editor.viewState.selections[0].active).toEqual({ line: 1, character: 6 });
    });

    it("keeps the selection when the click lands inside it", () => {
        const { app, editor } = setup();
        editor.viewState.selections = [createSelection(0, 1, 0, 8)];

        rightClick(app, editor, GUTTER + 4, 0);

        expect(editor.viewState.selections[0]).toMatchObject({
            anchor: { line: 0, character: 1 },
            active: { line: 0, character: 8 },
        });
    });

    it("keeps a multi-selection when the click lands inside one of its ranges", () => {
        const { app, editor } = setup();
        editor.viewState.selections = [createSelection(0, 1, 0, 4), createSelection(1, 1, 1, 8)];

        rightClick(app, editor, GUTTER + 4, 1);

        // Landing inside any one range keeps the WHOLE set: requiring every range
        // to contain the point would collapse a multi-cursor on right click.
        expect(editor.viewState.selections).toHaveLength(2);
    });

    it("selecting an entry executes its command", () => {
        const { app, editor, executed } = setup();

        rightClick(app, editor, GUTTER + 2, 0);
        const popup = openPopup(app);
        popup?.entries.find((e): e is MenuItemEntry => e.type !== "separator" && e.label === "Copy")?.onSelect?.();

        expect(executed).toEqual(["editor.action.clipboardCopyAction"]);
        expect(app.root.overlayLayer.hasVisibleItems()).toBe(false);
    });

    it("keyboard trigger anchors the menu at the caret", () => {
        const { app, editor } = setup();
        editor.viewState.selections = [createSelection(1, 3, 1, 3)];
        app.render();

        keyboardTrigger(editor);

        const items = app.root.overlayLayer.getItems();
        expect(items.length).toBe(1);
        const caret = editor.getCaretScreenCell();
        expect(caret).not.toBeNull();
        expect(items[0].position.x).toBe(caret!.x);
        expect(items[0].position.y).toBe(caret!.y + 1);
    });

    it("keyboard trigger falls back to the editor origin when the caret is scrolled out", () => {
        const { app, editor } = setup(Array.from({ length: 50 }, (_, i) => `line ${String(i)}`).join("\n"));
        editor.viewState.selections = [createSelection(0, 0, 0, 0)];
        editor.viewState.scrollTop = 30; // cursor (line 0) is outside the viewport
        app.render();

        keyboardTrigger(editor);

        expect(app.root.overlayLayer.getItems().length).toBe(1);
    });

    it("editor.contextmenu: false only places the caret and opens nothing", () => {
        const config = createTestConfigurationService({ "editor.contextmenu": false });
        const { app, editor } = setup(undefined, config);

        rightClick(app, editor, GUTTER + 6, 0);

        expect(app.root.overlayLayer.hasVisibleItems()).toBe(false);
        expect(editor.viewState.selections[0].active).toEqual({ line: 0, character: 6 });
        expect(editor.isFocused).toBe(true);
    });

    it("editor.contextmenu is read for the document's folder", () => {
        const folder = { uri: Uri.file("/repo/b"), settings: { "editor.contextmenu": false } };
        const { app, editor } = setup(undefined, createTestConfigurationService({}, [folder]));

        rightClick(app, editor, GUTTER + 6, 0);

        expect(app.root.overlayLayer.hasVisibleItems()).toBe(false);
    });

    it("ignores contextmenu events whose target is not inside an editor", () => {
        const { app, view } = setup();

        view.dispatchEvent(
            new TUIContextMenuEvent({
                trigger: "mouse",
                button: "right",
                screenX: 0,
                screenY: 0,
                localX: 0,
                localY: 0,
            }),
        );

        expect(app.root.overlayLayer.hasVisibleItems()).toBe(false);
    });

    it("ignores an already-prevented contextmenu event", () => {
        const { app, editor } = setup();
        editor.addEventListener(
            "contextmenu",
            (e) => {
                e.preventDefault();
            },
            { capture: true },
        );

        rightClick(app, editor, GUTTER + 2, 0);

        expect(app.root.overlayLayer.hasVisibleItems()).toBe(false);
    });
});
