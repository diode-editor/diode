import * as fs from "node:fs";
import * as path from "node:path";

import { Point } from "@tuidom/core/common/geometryPromitives";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { OverlayHostElement } from "@tuidom/elements/contextview/overlayHostElement";
import { TAB_HEIGHT } from "@tuidom/elements/editorgroup/editorTabItemElement";
import type { EditorTabStripElement } from "@tuidom/elements/editorgroup/editorTabStripElement";
import { FillerElement } from "@tuidom/elements/layout/fillerElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { diskFileService } from "../../../../../TestUtils/diskFileService.ts";
import { renderElement } from "../../../../../TestUtils/renderElement.ts";
import { createSwitchableIcons } from "../../../../../TestUtils/switchableIcons.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { createTestContextMenuService } from "../../../../../TestUtils/testContextMenuService.ts";
import { createTestEditorContextMenuController } from "../../../../../TestUtils/testEditorContextMenu.ts";
import { getFileIcon } from "../../../../base/common/fileIcons.ts";
import { EndOfLine } from "../../../../editor/common/core/endOfLine.ts";
import type { ILanguageService } from "../../../../editor/common/languages/iLanguageService.ts";
import { NULL_LANGUAGE_SERVICE } from "../../../../editor/common/languages/iLanguageService.ts";
import { NULL_TOKEN_STYLE_RESOLVER } from "../../../../editor/common/languages/iTokenStyleResolver.ts";
import { TokenizationRegistry } from "../../../../editor/common/languages/tokenizationRegistry.ts";
import { NULL_CONFIGURATION_SERVICE } from "../../../../platform/configuration/common/nullConfigurationService.ts";
import { type IFileWatcher, NULL_FILE_WATCHER } from "../../../../platform/files/common/iFileWatcher.ts";
import { NULL_LOG_SERVICE } from "../../../../platform/log/common/nullLogService.ts";
import { applyThemeVars } from "../../../../platform/theme/browser/themeStyleVars.ts";
import type { IProductIconService } from "../../../../platform/theme/common/productIconService.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { UndoRedoService } from "../../../../platform/undoRedo/common/undoRedoService.ts";
import { DialogService } from "../../../services/dialogs/browser/dialogService.ts";
import { EditorService } from "../../../services/editor/browser/editorService.ts";
import { ORPHAN_CHECK_DELAY_MS } from "../../../services/textfile/common/textFileModel.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";
import { ThemeService } from "../../../services/themes/common/themeService.ts";
import { FrameElement } from "../frameElement.ts";

import { EditorGroupComponent } from "./editorGroupComponent.ts";

interface IEditorGroup {
    service: EditorService;
    component: EditorGroupComponent;
    dialogs: DialogService;
}

function createEditorGroup(
    overrides: {
        languageService?: ILanguageService;
        themeService?: ThemeService;
        fileWatcher?: IFileWatcher;
        icons?: IProductIconService;
    } = {},
): IEditorGroup {
    const themeService = overrides.themeService ?? new ThemeService(WorkbenchTheme.fromThemeFile(darkPlusTheme));
    const dialogs = new DialogService();
    dialogs.attachHost(new BodyElement());
    const service = new EditorService(
        themeService,
        new TokenizationRegistry(),
        NULL_TOKEN_STYLE_RESOLVER,
        overrides.languageService ?? NULL_LANGUAGE_SERVICE,
        NULL_CONFIGURATION_SERVICE,
        new UndoRedoService(),
        overrides.fileWatcher ?? NULL_FILE_WATCHER,
        createTestEditorContextMenuController(),
        NULL_LOG_SERVICE,
        undefined,
        dialogs,
        undefined,
        undefined,
        diskFileService(),
    );
    const component = new EditorGroupComponent(
        service.editorGroups.activeGroup,
        service,
        createTestContextMenuService(),
        service.editorGroups,
        undefined,
        overrides.icons,
    );
    return { service, component, dialogs };
}

function tabStrip(component: EditorGroupComponent): EditorTabStripElement {
    return component.view.querySelector("EditorTabStripElement") as EditorTabStripElement;
}

function tabLabels(component: EditorGroupComponent): string[] {
    return tabStrip(component)
        .getItemElements()
        .map((item) => item.getLabel());
}

describe("EditorGroupComponent", () => {
    let tmpDir: string;
    let ws: ITempWorkspace;

    beforeEach(() => {
        ws = createTempWorkspace({ prefix: "diode-test-" });
        tmpDir = ws.dir;
    });

    afterEach(() => {
        ws.dispose();
    });

    function writeFile(name: string, content: string): string {
        const filePath = path.join(tmpDir, name);
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, content, "utf-8");
        return filePath;
    }

    describe("tab labels", () => {
        it("disambiguates tabs by parent directory when names collide", () => {
            const { service, component } = createEditorGroup();

            service.openFile(writeFile("standalone.ts", "s"));
            expect(tabLabels(component)).toEqual(["standalone.ts"]);

            service.openFile(writeFile(path.join("a", "index.ts"), "a"));
            service.openFile(writeFile(path.join("b", "index.ts"), "b"));

            expect(tabLabels(component)).toEqual(["standalone.ts", "index.ts — a", "index.ts — b"]);
        });

        it("disambiguates same-named files while untitled buffers keep their own labels", () => {
            // Mixed case: untitled buffers take no part in same-name disambiguation (their labels
            // are unique by construction), and their uri is not `file`, so there is no path to take.
            const { service, component } = createEditorGroup();

            service.newUntitled();
            service.openFile(writeFile(path.join("a", "index.ts"), "a"));
            service.newUntitled();
            service.openFile(writeFile(path.join("b", "index.ts"), "b"));

            expect(tabLabels(component)).toEqual(["Untitled-1", "index.ts — a", "Untitled-2", "index.ts — b"]);
        });

        it("extends the disambiguating suffix when parent directories also collide", () => {
            const { service, component } = createEditorGroup();

            service.openFile(writeFile(path.join("x", "common", "index.ts"), "x"));
            service.openFile(writeFile(path.join("y", "common", "index.ts"), "y"));

            const sep = path.sep;
            expect(tabLabels(component)).toEqual([`index.ts — x${sep}common`, `index.ts — y${sep}common`]);
        });

        it("labels untitled buffers Untitled-N, incrementing per buffer", () => {
            const { service, component } = createEditorGroup();

            service.newUntitled();
            expect(tabLabels(component)).toEqual(["Untitled-1"]);

            service.newUntitled();
            expect(tabLabels(component)).toEqual(["Untitled-1", "Untitled-2"]);
        });

        it("does not reuse a number after an untitled buffer is closed", () => {
            const { service, component } = createEditorGroup();

            service.newUntitled();
            service.newUntitled();
            service.editorGroups.activeGroup.closeTab(0);
            service.newUntitled();

            expect(tabLabels(component)).toEqual(["Untitled-2", "Untitled-3"]);
        });

        it("relabels to the basename after the buffer is saved to a path", async () => {
            const { service, component } = createEditorGroup();

            service.newUntitled();
            await service.getActiveEditor()!.saveAs(path.join(tmpDir, "note.txt"));

            expect(tabLabels(component)).toEqual(["note.txt"]);
        });
    });

    describe("content host", () => {
        /** The content slot occupant: inside the frame of the second vflex row, below the tab strip. */
        function contentSlot(component: EditorGroupComponent): TUIElement | null {
            const frame = component.view.getContent()!.getChildren()[1];
            expect(frame).toBeInstanceOf(FrameElement);
            return (frame as FrameElement).getChild();
        }

        it("view is a single overlay host with a stable per-group id", () => {
            const { component } = createEditorGroup();
            expect(component.view).toBeInstanceOf(OverlayHostElement);
            expect(component.view.id).toBe(`editorGroup-${String(component.group.id)}`);
        });

        it("shows the view of the active editor after a tab switch", () => {
            const { service, component } = createEditorGroup();
            service.openFile(writeFile("a.ts", "a"));
            service.openFile(writeFile("b.ts", "b"));

            service.editorGroups.activeGroup.activateTab(0);

            expect(contentSlot(component)).toBe(service.getActiveEditor()!.view);
        });

        it("swaps the slot back to the filler when the last tab closes, unparenting the pane view", () => {
            const { service, component } = createEditorGroup();
            service.openFile(writeFile("a.ts", "a"));
            const paneView = service.getActiveEditor()!.view;
            expect(contentSlot(component)).toBe(paneView);

            service.editorGroups.activeGroup.closeTab(0);

            expect(contentSlot(component)).toBeInstanceOf(FillerElement);
            expect(paneView.getParent()).toBeNull();
        });

        it("an empty group is painted with editor.background below the tab strip", () => {
            const { component } = createEditorGroup();
            const backend = renderElement(component.view, 10, 6, { themeVars: true });

            // The frame around the body lies on the body's background too.
            const bg = WorkbenchTheme.fromThemeFile(darkPlusTheme).getRequiredColor("editor.background");
            for (let y = TAB_HEIGHT; y < 6; y++) {
                for (let x = 0; x < 10; x++) {
                    expect(backend.getBgAt(new Point(x, y))).toBe(bg);
                }
            }
        });
    });

    describe("syncTabs", () => {
        it("updates tab strip with current file names", () => {
            const { service, component } = createEditorGroup();
            service.openFile(writeFile("a.ts", "a"));
            service.openFile(writeFile("b.ts", "b"));

            const items = tabStrip(component).getItemElements();
            expect(items).toHaveLength(2);
            expect(items[0].getLabel()).toBe("a.ts");
            expect(items[1].getLabel()).toBe("b.ts");
        });

        it("diode.icons.nerdFont: the tab icon and its color follow the setting live", async () => {
            const { icons, set } = createSwitchableIcons(true);
            const { service, component } = createEditorGroup({ icons });
            service.openFile(writeFile("a.ts", "a"));
            const setTabs = vi.spyOn(tabStrip(component), "setTabs");
            const tsIcon = getFileIcon("a.ts");

            await set(false);
            // No icon at all, not a blank cell: the strip drops the column together with its gap.
            expect(setTabs.mock.lastCall?.[0][0]).toMatchObject({ label: "a.ts", icon: "", iconColor: undefined });

            await set(true);
            expect(setTabs.mock.lastCall?.[0][0]).toMatchObject({ icon: tsIcon.icon, iconColor: tsIcon.color });
            expect(tabStrip(component).getItemElements()[0].getIcon()).toBe(tsIcon.icon);
        });

        it("sets active index on tab strip", () => {
            const { service, component } = createEditorGroup();
            service.openFile(writeFile("a.ts", "a"));
            service.openFile(writeFile("b.ts", "b"));

            expect(tabStrip(component).activeIndex).toBe(1);

            service.editorGroups.activeGroup.activateTab(0);
            expect(tabStrip(component).activeIndex).toBe(0);
        });
    });

    describe("modified state", () => {
        it("tab becomes modified after document edit", () => {
            const { service, component } = createEditorGroup();
            const fp = writeFile("a.ts", "const x = 1;");

            service.openFile(fp);
            const editor = service.getActiveEditor()!;
            editor.viewState.insertText("y");

            const items = tabStrip(component).getItemElements();
            expect(items[0].getModified()).toBe(true);
        });

        it("tab becomes not-modified after save", async () => {
            const { service, component } = createEditorGroup();
            const fp = writeFile("a.ts", "const x = 1;");

            service.openFile(fp);
            const editor = service.getActiveEditor()!;
            editor.viewState.insertText("y");
            await editor.save();

            const items = tabStrip(component).getItemElements();
            expect(items[0].getModified()).toBe(false);
        });

        it("tab becomes modified immediately after an EOL conversion", () => {
            const { service, component } = createEditorGroup();
            service.openFile(writeFile("a.ts", "a\nb"));

            service.getActiveEditor()!.setEol(EndOfLine.CRLF);

            const items = tabStrip(component).getItemElements();
            expect(items[0].getModified()).toBe(true);
        });

        it("tab clears the modified marker after undoing an EOL conversion", () => {
            const { service, component } = createEditorGroup();
            service.openFile(writeFile("a.ts", "a\nb"));
            const editor = service.getActiveEditor()!;

            editor.setEol(EndOfLine.CRLF);
            editor.undo();

            const items = tabStrip(component).getItemElements();
            expect(items[0].getModified()).toBe(false);
        });
    });

    describe("tab callbacks", () => {
        it("onTabActivate switches to the clicked tab", () => {
            const { service, component } = createEditorGroup();
            service.openFile(writeFile("a.ts", "a"));
            service.openFile(writeFile("b.ts", "b"));

            tabStrip(component).onTabActivate?.(0);

            expect(service.editorGroups.activeGroup.activeIndex).toBe(0);
        });

        it("onTabClose closes the clicked tab", () => {
            const { service, component } = createEditorGroup();
            service.openFile(writeFile("a.ts", "a"));
            service.openFile(writeFile("b.ts", "b"));

            tabStrip(component).onTabClose?.(0);

            expect(service.editorGroups.activeGroup.editorCount).toBe(1);
            expect(service.getActiveEditor()?.fileName).toBe("b.ts");
        });

        it("onTabClose on a modified editor asks to save instead of closing", async () => {
            const { service, component, dialogs } = createEditorGroup();
            service.openFile(writeFile("a.ts", "const x = 1;"));
            service.openFile(writeFile("b.ts", "b"));
            service.getEditors()[0].viewState.insertText("y");

            tabStrip(component).onTabClose?.(0);

            expect(dialogs.getOpenConfirmSaveDialog()).not.toBeNull();
            expect(tabLabels(component)).toEqual(["a.ts", "b.ts"]);
            expect(service.editorGroups.activeGroup.activeIndex).toBe(0);

            dialogs.getOpenConfirmSaveDialog()?.onDontSave?.();
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(tabLabels(component)).toEqual(["b.ts"]);
        });
    });

    describe("deleted file", () => {
        afterEach(() => {
            vi.useRealTimers();
        });

        it("the tab is struck through, red and has the (deleted) suffix; a returning file clears it all", () => {
            vi.useFakeTimers();
            let onChange = (): void => undefined;
            const fileWatcher: IFileWatcher = {
                watchFile: (_path, cb) => {
                    onChange = cb;
                    return { dispose: () => undefined };
                },
            };
            const { service, component } = createEditorGroup({ fileWatcher });
            const fp = writeFile("a.ts", "a");
            service.openFile(fp);
            const item = (): ReturnType<EditorTabStripElement["getItemElements"]>[number] =>
                tabStrip(component).getItemElements()[0];

            fs.rmSync(fp);
            onChange();
            vi.advanceTimersByTime(ORPHAN_CHECK_DELAY_MS);

            expect(item().getDeleted()).toBe(true);
            expect(tabLabels(component)).toEqual(["a.ts (deleted)"]);
            // Frame: the name is painted with list.errorForeground (registry default #F88070).
            const backend = renderElement(component.view, 40, 3, { themeVars: true });
            const labelRow = 1;
            const labelX =
                item().globalPosition.x +
                backend.getTextAt(new Point(item().globalPosition.x, labelRow), 20).indexOf("a.ts");
            expect(backend.getFgAt(new Point(labelX, labelRow))).toBe(0xf88070);

            fs.writeFileSync(fp, "a");
            onChange();

            expect(item().getDeleted()).toBe(false);
            expect(tabLabels(component)).toEqual(["a.ts"]);
        });
    });

    describe("updateStyles with missing colors", () => {
        it("uses the default color registry when the theme omits editor foreground/background", () => {
            const emptyTheme = WorkbenchTheme.fromThemeFile({ name: "empty", type: "dark", colors: {} });
            const themeService = new ThemeService(WorkbenchTheme.fromThemeFile(darkPlusTheme));
            const { service, component } = createEditorGroup({ themeService });
            service.openFile(writeFile("a.ts", "a"));

            // fromThemeFile layers registry defaults UNDER the theme colors, so editor.*
            // tokens always resolve, even with an empty theme.
            applyThemeVars(component.view, emptyTheme);
            expect(() => renderElement(component.view, 10, 5, { resolveStyles: true })).not.toThrow();
            expect(component.view.resolvedStyle.fg).toBe(0xd4d4d4); // default dark "editor.foreground"
            expect(component.view.resolvedStyle.bg).toBe(0x1e1e1e); // default dark "editor.background"
        });
    });
});
