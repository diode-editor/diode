import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import { TUIContextMenuEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import type { MenuBarElement } from "@tuidom/elements/menu/menuBarElement";
import type { MenuEntry, MenuItemEntry } from "@tuidom/elements/menu/popupMenuElement";
import { PopupMenuElement } from "@tuidom/elements/menu/popupMenuElement";
import { describe, expect, it, vi } from "vitest";

import { createAppTestHarness } from "../../../TestUtils/AppTestHarness.ts";
import type { TestApp } from "../../../TestUtils/TestApp.ts";
import type { EditorElement } from "../../editor/browser/editorElement.ts";
import { UserKeybindingsDIToken } from "../../platform/keybinding/common/userKeybindings.ts";
import { HostProcessDIToken } from "../services/lifecycle/common/hostProcess.ts";

function openMenu(testApp: TestApp, mnemonic: string): PopupMenuElement {
    testApp.sendKey(`Alt+${mnemonic}`);
    const popup = testApp.querySelector("PopupMenuElement") as PopupMenuElement | null;
    expect(popup).not.toBeNull();
    return popup!;
}

function entryByLabel(popup: PopupMenuElement, label: string): MenuItemEntry {
    const found = popup.entries.find((e): e is MenuItemEntry => e.type !== "separator" && e.label === label);
    expect(found, `entry "${label}" should exist`).toBeDefined();
    return found!;
}

function itemLabels(popup: PopupMenuElement): string[] {
    return popup.entries.filter((e): e is MenuItemEntry => e.type !== "separator").map((e) => e.label);
}

describe("Workbench — menu bar wiring", () => {
    it("opens the File menu and renders its entries", () => {
        const { testApp } = createAppTestHarness();
        const popup = openMenu(testApp, "f");
        expect(itemLabels(popup)).toEqual([
            "New Untitled File",
            "New File...",
            "New Folder...",
            "Open File...",
            "Open Folder...",
            "Open Workspace from File...",
            "Save",
            "Save As...",
            "Save All",
            "Add Folder to Workspace...",
            "Save Workspace As...",
            "Settings",
            "Keyboard Shortcuts",
            "Keyboard Shortcuts (JSON)",
            "Snippets",
            "Revert File",
            "Close Editor",
            "Reload Window",
            "Exit",
        ]);
    });

    it("File → Open File... runs the open-file command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "f");

        entryByLabel(popup, "Open File...").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.files.openFile");
    });

    it("File → Open Folder... runs the open-folder command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "f");

        entryByLabel(popup, "Open Folder...").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.files.openFolder");
    });

    it("File → Open Workspace from File... runs the open-workspace command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "f");

        entryByLabel(popup, "Open Workspace from File...").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.openWorkspace");
    });

    it("File → New Untitled File runs the new-untitled command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "f");

        entryByLabel(popup, "New Untitled File").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.files.newUntitledFile");
    });

    it("File → Save runs the save command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "f");

        entryByLabel(popup, "Save").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.files.save");
    });

    it("File → Settings runs the open-settings command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "f");

        entryByLabel(popup, "Settings").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.openSettings");
    });

    it("File → Keyboard Shortcuts runs the open-keybindings command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "f");

        entryByLabel(popup, "Keyboard Shortcuts").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.openGlobalKeybindings");
    });

    it("File → Exit triggers the quit command (and the quit flow)", async () => {
        const exit = vi.fn();
        const { testApp, commands } = createAppTestHarness({
            containerOverrides: (container) => {
                container.bind(HostProcessDIToken, () => ({ exit, restart: () => undefined }));
            },
        });
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "f");

        entryByLabel(popup, "Exit").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.quit");
        // The farewell runs on microtasks.
        await vi.waitFor(() => {
            expect(exit).toHaveBeenCalledOnce();
        });
    });

    it("opens the Edit menu and renders its entries", () => {
        const { testApp } = createAppTestHarness();
        const popup = openMenu(testApp, "e");
        expect(itemLabels(popup)).toEqual([
            "Undo",
            "Redo",
            "Cut",
            "Copy",
            "Paste",
            "Find",
            "Find Next",
            "Find Previous",
            "Toggle Line Comment",
            "Toggle Block Comment",
        ]);
    });

    it("Edit → Undo runs the undo command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "e");

        entryByLabel(popup, "Undo").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("undo");
    });

    it("Edit → Redo runs the redo command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "e");

        entryByLabel(popup, "Redo").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("redo");
    });

    it("Edit → Cut runs the clipboard cut command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "e");

        entryByLabel(popup, "Cut").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("editor.action.clipboardCutAction");
    });

    it("Edit → Copy runs the clipboard copy command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "e");

        entryByLabel(popup, "Copy").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("editor.action.clipboardCopyAction");
    });

    it("Edit → Paste runs the clipboard paste command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "e");

        entryByLabel(popup, "Paste").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("editor.action.clipboardPasteAction");
    });

    it("Edit → Find runs the find command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "e");

        entryByLabel(popup, "Find").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("actions.find");
    });

    it("Edit → Find Next runs the next-match command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "e");

        entryByLabel(popup, "Find Next").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("editor.action.nextMatchFindAction");
    });

    it("Edit → Find Previous runs the previous-match command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "e");

        entryByLabel(popup, "Find Previous").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("editor.action.previousMatchFindAction");
    });

    it("opens the Selection menu and renders its entries", () => {
        const { testApp } = createAppTestHarness();
        const popup = openMenu(testApp, "s");
        expect(itemLabels(popup)).toEqual([
            "Select All",
            "Expand Selection",
            "Shrink Selection",
            "Copy Line Up",
            "Copy Line Down",
            "Move Line Up",
            "Move Line Down",
            "Duplicate Selection",
            "Add Cursor Above",
            "Add Cursor Below",
            "Add Cursors to Line Ends",
            "Add Selection To Next Find Match",
            "Add Selection To Previous Find Match",
            "Move Last Selection To Next Find Match",
            "Move Last Selection To Previous Find Match",
            "Select All Occurrences",
        ]);
    });

    it("Selection → Select All runs the select-all command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "s");

        entryByLabel(popup, "Select All").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("editor.action.selectAll");
    });

    it("Selection → Expand / Shrink Selection run the smart select commands", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");

        entryByLabel(openMenu(testApp, "s"), "Expand Selection").onSelect?.();
        expect(executeSpy).toHaveBeenCalledWith("editor.action.smartSelect.expand");

        entryByLabel(openMenu(testApp, "s"), "Shrink Selection").onSelect?.();
        expect(executeSpy).toHaveBeenCalledWith("editor.action.smartSelect.shrink");
    });

    it("opens the View menu and renders its entries", () => {
        const { testApp } = createAppTestHarness();
        const popup = openMenu(testApp, "v");
        expect(itemLabels(popup)).toEqual([
            "Command Palette...",
            "Open Editors...",
            "Color Theme",
            "Explorer",
            "Search",
            "Source Control",
            "Run",
            "Extensions",
            "References",
            "Testing",
            "Problems",
            "Output",
            "Debug Console",
            "Terminal",
            "Toggle Primary Side Bar",
            "Toggle Secondary Side Bar",
            "Toggle Panel",
            "Increase Side Bar Width",
            "Decrease Side Bar Width",
            "Reset Side Bar Width",
            "Word Wrap",
        ]);
    });

    it("View → Command Palette runs the show-commands command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "v");

        entryByLabel(popup, "Command Palette...").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.showCommands");
    });

    it("View → Increase Side Bar Width runs the increase-width command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "v");

        entryByLabel(popup, "Increase Side Bar Width").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.increaseSidebarWidth");
    });

    it("View → Explorer runs the explorer command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "v");

        entryByLabel(popup, "Explorer").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.view.explorer");
    });

    it("View → Search runs the search command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "v");

        entryByLabel(popup, "Search").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.view.search");
    });

    it("View → Toggle Primary Side Bar toggles the left panel visibility", () => {
        const { testApp, workbench } = createAppTestHarness();
        workbench.openFile("/tmp/menu-toggle-sidebar.txt");
        testApp.render();
        const layout = testApp.querySelector("WorkbenchLayoutElement") as unknown as {
            getLeftPanelVisible: () => boolean;
        };
        const before = layout.getLeftPanelVisible();

        const popup = openMenu(testApp, "v");
        entryByLabel(popup, "Toggle Primary Side Bar").onSelect?.();

        expect(layout.getLeftPanelVisible()).toBe(!before);
    });

    it("opens the Go menu and renders its entries", () => {
        const { testApp } = createAppTestHarness();
        const popup = openMenu(testApp, "g");
        expect(itemLabels(popup)).toEqual([
            "Go to File...",
            "Go to Line/Column...",
            // The visual cycle pair (Ctrl+PgDn/PgUp) comes before the MRU pair, as in VS Code.
            "Next Editor",
            "Previous Editor",
            "Next Used Editor",
            "Alternate Editor",
            "Previous Used Editor",
            "Go to Symbol in Workspace...",
            "Go to Symbol in Editor...",
        ]);
    });

    it("Go → Go to File runs the quick-open command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "g");

        entryByLabel(popup, "Go to File...").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.quickOpen");
    });

    it("Go → Next Editor runs the next-editor command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "g");

        entryByLabel(popup, "Next Editor").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.nextEditor");
    });

    it("Go → Next Used Editor runs the MRU cycle command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "g");

        entryByLabel(popup, "Next Used Editor").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.nextEditorInGroup");
    });

    it("File → Close Editor runs the close-active-editor command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "f");

        entryByLabel(popup, "Close Editor").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.closeActiveEditor");
    });

    it("derives the menu shortcut from the keybinding registry", () => {
        const { testApp } = createAppTestHarness();
        const popup = openMenu(testApp, "f");

        expect(entryByLabel(popup, "Save").shortcut).toBe("Ctrl+S");
    });

    it("omits the shortcut for commands without a keybinding", () => {
        const { testApp } = createAppTestHarness();
        const popup = openMenu(testApp, "h");

        expect(entryByLabel(popup, "About").shortcut).toBeUndefined();
    });

    it("opens the Help menu and renders its entries", () => {
        const { testApp } = createAppTestHarness();
        const popup = openMenu(testApp, "h");
        expect(itemLabels(popup)).toEqual(["About"]);
    });

    it("Help → About runs the show-about-dialog command", () => {
        const { testApp, commands } = createAppTestHarness();
        const executeSpy = vi.spyOn(commands, "execute");
        const popup = openMenu(testApp, "h");

        entryByLabel(popup, "About").onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.showAboutDialog");
    });

    it("show-about-dialog command opens the About dialog", () => {
        const { testApp, commands } = createAppTestHarness();
        expect(testApp.querySelector("#aboutDialog")).toBeNull();

        commands.execute("workbench.action.showAboutDialog");
        testApp.render();

        expect(testApp.querySelector("#aboutDialog")).not.toBeNull();
    });

    it("reuses the About dialog on reopen and closes it via its callback", () => {
        const { testApp, commands } = createAppTestHarness();

        commands.execute("workbench.action.showAboutDialog");
        testApp.render();
        const dialog = testApp.querySelector("#aboutDialog");
        expect(dialog).not.toBeNull();

        // Reopening reuses the same dialog instance (covers the not-null branch).
        commands.execute("workbench.action.showAboutDialog");
        testApp.render();
        expect(testApp.querySelector("#aboutDialog")).toBe(dialog);

        expect(() => (dialog as unknown as { onClose?: () => void }).onClose?.()).not.toThrow();
    });

    it("menu bar element is present in the DOM", () => {
        const { testApp } = createAppTestHarness();
        expect(testApp.querySelector("MenuBarElement")).not.toBeNull();
    });

    it("selecting a menu item closes the popup", () => {
        const { testApp } = createAppTestHarness();
        const menuBar = testApp.querySelector("MenuBarElement") as MenuBarElement;
        openMenu(testApp, "f");
        expect(menuBar.isMenuOpen).toBe(true);

        // The menu bar wraps onSelect to deactivate; drive it through the bar UI.
        testApp.sendKey("Enter"); // activate the first highlighted entry (Save)

        expect(menuBar.isMenuOpen).toBe(false);
    });
});

describe("Workbench — editor context menu", () => {
    function getEditorEntries(testApp: TestApp): MenuEntry[] {
        const editor = testApp.querySelector("EditorElement") as EditorElement;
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
        const items = testApp.root.overlayLayer.getItems();
        const popup = items[items.length - 1].element as PopupMenuElement;
        return popup.entries;
    }

    it("populates editor context menu entries when an editor is created", () => {
        const { testApp, workbench } = createAppTestHarness();
        workbench.openFile("/tmp/menu-ctx-create.txt");
        testApp.render();

        const labels = getEditorEntries(testApp)
            .filter((e): e is MenuItemEntry => e.type !== "separator")
            .map((e) => e.label);
        // Language feature items are gated by `editorHas*Provider` (their visibility is covered in
        // `workbench.contextMenu.test.ts`); the only providers here are the snippet code actions, on every file,
        // as upstream.
        expect(labels).toEqual([
            "Change All Occurrences",
            "Refactor...",
            "Source Action...",
            "Quick Fix",
            "Cut",
            "Copy",
            "Paste",
            "Command Palette...",
        ]);
    });

    it("editor context menu Copy entry runs the copy command", () => {
        const { testApp, workbench, commands } = createAppTestHarness();
        workbench.openFile("/tmp/menu-ctx-copy.txt");
        testApp.render();
        const executeSpy = vi.spyOn(commands, "execute");

        const copy = getEditorEntries(testApp).find(
            (e): e is MenuItemEntry => e.type !== "separator" && e.label === "Copy",
        )!;
        copy.onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("editor.action.clipboardCopyAction");
    });

    it("editor context menu Cut entry runs the cut command", () => {
        const { testApp, workbench, commands } = createAppTestHarness();
        workbench.openFile("/tmp/menu-ctx-cut.txt");
        testApp.render();
        const executeSpy = vi.spyOn(commands, "execute");

        const cut = getEditorEntries(testApp).find(
            (e): e is MenuItemEntry => e.type !== "separator" && e.label === "Cut",
        )!;
        cut.onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("editor.action.clipboardCutAction");
    });

    it("editor context menu Paste entry runs the paste command", () => {
        const { testApp, workbench, commands } = createAppTestHarness();
        workbench.openFile("/tmp/menu-ctx-paste.txt");
        testApp.render();
        const executeSpy = vi.spyOn(commands, "execute");

        const paste = getEditorEntries(testApp).find(
            (e): e is MenuItemEntry => e.type !== "separator" && e.label === "Paste",
        )!;
        paste.onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("editor.action.clipboardPasteAction");
    });

    it("editor context menu Command Palette entry runs the palette command", () => {
        const { testApp, workbench, commands } = createAppTestHarness();
        workbench.openFile("/tmp/menu-ctx-palette.txt");
        testApp.render();
        const executeSpy = vi.spyOn(commands, "execute");

        const palette = getEditorEntries(testApp).find(
            (e): e is MenuItemEntry => e.type !== "separator" && e.label === "Command Palette...",
        )!;
        palette.onSelect?.();

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.showCommands");
    });
});

describe("Workbench — keybinding vs menu mnemonic", () => {
    it("a keybinding on Alt+letter beats the menu mnemonic (as in VS Code): the command, not the View menu", () => {
        const { testApp, commands } = createAppTestHarness({
            containerOverrides: (container) => {
                container.bind(UserKeybindingsDIToken, () => [
                    { key: "alt+v", command: "workbench.action.togglePanel" },
                ]);
            },
        });
        const executeSpy = vi.spyOn(commands, "execute");

        testApp.sendKey("Alt+V");

        expect(executeSpy).toHaveBeenCalledWith("workbench.action.togglePanel");
        expect(testApp.querySelector("PopupMenuElement")).toBeNull();
        testApp.sendKey("Alt+G");
        expect(testApp.querySelector("PopupMenuElement")).not.toBeNull();
    });
});

describe("Workbench — mnemonics and Alt keybindings in a non-Latin layout", () => {
    /** Kitty with report-alternate-keys: the terminal sends the base-layout key, the engine puts it in `code`. */
    function sendKittyAltKey(testApp: TestApp, key: string, code: string): void {
        const target = testApp.app.focusManager?.activeElement ?? testApp.app.root!;
        target.dispatchEvent(new TUIKeyboardEvent("keydown", { key, code, altKey: true, bubbles: true }));
    }

    it("Alt+Cyrillic a (Russian layout, legacy ESC prefix — tmux) opens File", () => {
        const { testApp } = createAppTestHarness();

        testApp.sendKey("Alt+\u0430"); // "Alt+a (Cyrillic)"

        const popup = testApp.querySelector("PopupMenuElement") as PopupMenuElement | null;
        expect(popup && itemLabels(popup)[0]).toBe("New Untitled File");
    });

    it("Alt+Cyrillic u (Russian layout, kitty: code KeyE) opens Edit", () => {
        const { testApp } = createAppTestHarness();

        sendKittyAltKey(testApp, "\u0443", "KeyE"); // "u (Cyrillic)"

        const popup = testApp.querySelector("PopupMenuElement") as PopupMenuElement | null;
        expect(popup && itemLabels(popup)[0]).toBe("Undo");
    });

    it("an alt+<letter> keybinding fires from the same physical key in the Russian layout, both input paths", () => {
        const { testApp, commands } = createAppTestHarness({
            containerOverrides: (container) => {
                container.bind(UserKeybindingsDIToken, () => [
                    { key: "alt+v", command: "workbench.action.togglePanel" },
                ]);
            },
        });
        const executeSpy = vi.spyOn(commands, "execute");

        testApp.sendKey("Alt+\u043c"); // "Alt+m (Cyrillic)"
        sendKittyAltKey(testApp, "\u043c", "KeyV"); // "m (Cyrillic)"

        expect(executeSpy.mock.calls.filter(([id]) => id === "workbench.action.togglePanel")).toHaveLength(2);
        expect(testApp.querySelector("PopupMenuElement")).toBeNull();
    });
});
