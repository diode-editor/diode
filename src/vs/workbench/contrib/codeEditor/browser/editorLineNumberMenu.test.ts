import { Size } from "@tuidom/core/common/geometryPromitives";
import type { MenuEntry, MenuItemEntry, MenuSubmenuEntry } from "@tuidom/elements/menu/popupMenuElement";
import { describe, expect, it } from "vitest";

import { simulateClick } from "../../../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { EditorElement } from "../../../../editor/browser/editorElement.ts";
import { createCursorSelection, createSelection } from "../../../../editor/common/core/iSelection.ts";
import { TextDocument } from "../../../../editor/common/model/textDocument.ts";
import { EditorViewState } from "../../../../editor/common/viewModel/editorViewState.ts";
import { MenuRegistry } from "../../../../platform/actions/common/menuRegistry.ts";
import { MenuService } from "../../../../platform/actions/common/menuService.ts";
import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import type { ContextMenuService } from "../../../../platform/contextview/browser/contextMenuService.ts";
import type { IContextMenuDelegate } from "../../../../platform/contextview/common/contextMenuDelegate.ts";
import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";
import type {
    IExtensionContributions,
    IExtensionMenuItemContribution,
} from "../../../../platform/extensions/common/iExtensionManifest.ts";
import { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { registerExtensionMenus } from "../../../services/extensions/common/extensionMenuContributor.ts";
import type { NotificationService } from "../../../services/notification/browser/notificationService.ts";

import { EditorLineNumberContextMenu, type ILineNumberMenuEditor } from "./editorLineNumberMenu.ts";

const TEXT = ["first", "second", "third", "fourth", "fifth"].join("\n");
const URI = Uri.file("/w/notes.txt");

interface IOpenEditor {
    readonly editor: ILineNumberMenuEditor;
    readonly element: EditorElement;
    readonly app: TestApp;
}

function setup() {
    const commands = new CommandRegistry();
    const contextKeys = new ContextKeyService();
    const registry = new MenuRegistry(commands, new KeybindingRegistry(), contextKeys, []);
    const shown: IContextMenuDelegate[] = [];
    const contextMenu = {
        showContextMenu: (delegate: IContextMenuDelegate) => shown.push(delegate),
    } as unknown as ContextMenuService;
    const toasts: { severity: string; message: string }[] = [];
    const notifications = {
        show: (message: { severity: string; message: string }) => toasts.push(message),
    } as unknown as NotificationService;
    const open: ILineNumberMenuEditor[] = [];
    const editorsChanged = new Emitter<void>();
    const menu = new EditorLineNumberContextMenu(
        { getEditors: () => open, onDidChangeEditors: editorsChanged.event },
        new MenuService(registry),
        contextMenu,
        commands,
        notifications,
    );

    const openEditor = (): IOpenEditor => {
        const element = new EditorElement(new EditorViewState(new TextDocument(TEXT)));
        element.occurrenceHighlightEnabled = false;
        const app = TestApp.createWithContent(element, new Size(30, 8));
        app.render();
        const editor: ILineNumberMenuEditor = {
            uri: URI,
            languageId: "plaintext",
            view: element,
            viewState: element.viewState,
            onDidContextMenuGutter: (listener) => element.onDidContextMenuGutter(listener),
        };
        open.push(editor);
        editorsChanged.fire();
        return { editor, element, app };
    };
    const close = (editor: IOpenEditor): void => {
        open.splice(open.indexOf(editor.editor), 1);
        editorsChanged.fire();
    };
    /** A right click on the 0-based line's number (column 2: after the padding) or its glyph lane (column 0). */
    const rightClick = ({ app }: IOpenEditor, line: number, x = 2): void => {
        app.render();
        simulateClick(app, x, line, "right");
    };
    const entries = (): MenuEntry[] => shown.at(-1)?.getEntries?.() ?? [];
    const labels = (list: readonly MenuEntry[] = entries()): string[] =>
        list.map((entry) => (entry.type === "separator" ? "-" : entry.label));
    const select = (label: string, list: readonly MenuEntry[] = entries()): void => {
        const entry = list.find((candidate) => candidate.type !== "separator" && candidate.label === label);
        expect(entry, `"${label}" in ${labels(list).join(", ")}`).toBeDefined();
        (entry as MenuItemEntry).onSelect?.();
    };
    /** The items of `editor/lineNumber/context`, or a whole `contributes`. */
    const contribute = (contributes: readonly IExtensionMenuItemContribution[] | IExtensionContributions): void => {
        const extension = {
            id: "test.ext",
            manifest: {
                name: "ext",
                publisher: "test",
                version: "0.0.1",
                contributes: Array.isArray(contributes)
                    ? { menus: { "editor/lineNumber/context": contributes } }
                    : contributes,
            },
        } as unknown as IExtension;
        registerExtensionMenus([extension], registry);
    };
    return {
        menu,
        commands,
        contextKeys,
        registry,
        shown,
        toasts,
        openEditor,
        close,
        rightClick,
        entries,
        labels,
        select,
        contribute,
    };
}

describe("EditorLineNumberContextMenu", () => {
    it("an extension's item: its when reads editorLineNumber (1-based), its command gets { lineNumber, uri }", () => {
        const s = setup();
        const calls: unknown[][] = [];
        s.commands.register("ext.third", (...args) => calls.push(args), "On Third");
        s.contribute([{ command: "ext.third", when: "editorLineNumber == 3" }]);
        const open = s.openEditor();

        s.rightClick(open, 1);
        expect(s.shown).toHaveLength(1);
        expect(s.labels()).toEqual([]);

        s.rightClick(open, 2);
        expect(s.labels()).toEqual(["On Third"]);
        s.select("On Third");

        expect(calls).toEqual([[{ lineNumber: 3, uri: URI }]]);
        expect((calls[0][0] as { uri: unknown }).uri).toBe(URI);
    });

    it("`in` and `not in` an array of numbers set by setContext", () => {
        const s = setup();
        s.commands.register("ext.add", () => undefined, "Add Mark");
        s.commands.register("ext.remove", () => undefined, "Remove Mark");
        s.contribute([
            { command: "ext.add", when: "editorLineNumber not in myext.lines", group: "marks" },
            { command: "ext.remove", when: "editorLineNumber in myext.lines", group: "marks" },
        ]);
        s.contextKeys.setRaw("myext.lines", [2, 5]);
        const open = s.openEditor();

        s.rightClick(open, 1);
        expect(s.labels()).toEqual(["Remove Mark"]);
        s.rightClick(open, 2);
        expect(s.labels()).toEqual(["Add Mark"]);
        s.rightClick(open, 4, 0);
        expect(s.labels()).toEqual(["Remove Mark"]);
    });

    it("the generators' groups by name, then the menu's groups (navigation first), a separator between groups", () => {
        const s = setup();
        s.menu.registerGutterActionsGenerator(({ line }, result) => {
            result.push({ label: `Debug ${String(line)}` }, "2_debug");
            result.push({ label: "Nav" });
        });
        s.menu.registerGutterActionsGenerator((_context, result) => {
            result.push({ label: "Run" }, "1_testing");
            result.push({ label: "Reveal" }, "1_testing");
        });
        for (const id of ["ext.z", "ext.mark", "ext.nav"]) s.commands.register(id, () => undefined, id);
        s.contribute([
            { command: "ext.z", group: "z" },
            { command: "ext.mark", group: "bookmarks" },
            { command: "ext.nav", group: "navigation" },
        ]);
        const open = s.openEditor();

        s.rightClick(open, 3);

        expect(s.labels()).toEqual([
            "Run",
            "Reveal",
            "-",
            "Debug 3",
            "-",
            "Nav",
            "-",
            "ext.nav",
            "-",
            "ext.mark",
            "-",
            "ext.z",
        ]);
    });

    it("a submenu's item runs with the line's argument too", () => {
        const s = setup();
        const calls: unknown[][] = [];
        s.commands.register("ext.inner", (...args) => calls.push(args), "Inner");
        s.contribute({
            submenus: [{ id: "ext.more", label: "More" }],
            menus: {
                "editor/lineNumber/context": [{ submenu: "ext.more" }],
                "ext.more": [{ command: "ext.inner" }],
            },
        });
        const open = s.openEditor();

        s.rightClick(open, 0);
        const submenu = s.entries()[0] as MenuSubmenuEntry;
        expect(submenu.label).toBe("More");
        s.select("Inner", submenu.entries as MenuEntry[]);

        expect(calls).toEqual([[{ lineNumber: 1, uri: URI }]]);
    });

    it("a failing command is an error toast", async () => {
        const s = setup();
        s.commands.register(
            "ext.throws",
            () => {
                throw new Error("no bookmark here");
            },
            "Throws",
        );
        s.commands.register("ext.rejects", () => Promise.reject(new Error("later")), "Rejects");
        s.contribute([{ command: "ext.throws" }, { command: "ext.rejects" }]);
        const open = s.openEditor();

        s.rightClick(open, 0);
        s.select("Throws");
        s.select("Rejects");
        await Promise.resolve();
        await Promise.resolve();

        expect(s.toasts).toEqual([
            { severity: "error", message: "no bookmark here", modal: false, items: [] },
            { severity: "error", message: "later", modal: false, items: [] },
        ]);
    });

    it("opens at the click with the editor as the owner", () => {
        const s = setup();
        const open = s.openEditor();

        s.rightClick(open, 2, 1);

        expect(s.shown[0].getAnchor()).toEqual({ screenX: 1, screenY: 2 });
        expect(s.shown[0].getOwner()).toBe(open.element);
    });

    it("a disposed generator and a closed editor are gone", () => {
        const s = setup();
        const generator = s.menu.registerGutterActionsGenerator((_context, result) => {
            result.push({ label: "Gen" });
        });
        const open = s.openEditor();
        s.rightClick(open, 0);
        expect(s.labels()).toEqual(["Gen"]);

        generator.dispose();
        s.rightClick(open, 0);
        expect(s.labels()).toEqual([]);

        s.close(open);
        s.rightClick(open, 0);
        expect(s.shown).toHaveLength(2);

        const again = s.openEditor();
        s.menu.dispose();
        s.rightClick(again, 0);
        expect(s.shown).toHaveLength(2);
    });

    describe("the selection", () => {
        it("a click on a line number selects the whole line, the caret at its end, the menu empty too", () => {
            const s = setup();
            const open = s.openEditor();
            open.element.viewState.selections = [createCursorSelection(0, 2)];

            s.rightClick(open, 2);

            expect(open.element.viewState.selections).toEqual([createSelection(2, 0, 2, 5)]);
            expect(s.labels()).toEqual([]);
        });

        it("a non-empty selection elsewhere gives way to the line", () => {
            const s = setup();
            const open = s.openEditor();
            open.element.viewState.selections = [createSelection(0, 0, 1, 3)];

            s.rightClick(open, 3);

            expect(open.element.viewState.selections).toEqual([createSelection(3, 0, 3, 6)]);
        });

        it("a non-empty selection below the line gives way to it too", () => {
            const s = setup();
            const open = s.openEditor();
            open.element.viewState.selections = [createSelection(3, 0, 4, 2)];

            s.rightClick(open, 2);

            expect(open.element.viewState.selections).toEqual([createSelection(2, 0, 2, 5)]);
        });

        it("a non-empty selection touching the line stays: inside, across it, ending at its start, one of several", () => {
            const s = setup();
            const open = s.openEditor();
            const kept = [
                [createSelection(2, 1, 2, 3)],
                [createSelection(4, 2, 1, 0)],
                [createSelection(0, 1, 2, 0)],
                [createCursorSelection(0, 0), createSelection(2, 4, 3, 1)],
            ];
            for (const selections of kept) {
                open.element.viewState.selections = selections;
                s.rightClick(open, 2);
                expect(open.element.viewState.selections).toEqual(selections);
            }
        });

        it("a selection ending at the end of the line above does not touch it", () => {
            const s = setup();
            const open = s.openEditor();
            open.element.viewState.selections = [createSelection(0, 0, 1, 6)];

            s.rightClick(open, 2);

            expect(open.element.viewState.selections).toEqual([createSelection(2, 0, 2, 5)]);
        });

        it("a click on the glyph lane leaves the selection and the caret", () => {
            const s = setup();
            const open = s.openEditor();
            open.element.viewState.selections = [createCursorSelection(0, 2)];

            s.rightClick(open, 2, 0);

            expect(open.element.viewState.selections).toEqual([createCursorSelection(0, 2)]);
        });
    });
});
