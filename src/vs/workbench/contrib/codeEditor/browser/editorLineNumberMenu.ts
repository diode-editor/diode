import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import type { MenuEntry } from "@tuidom/elements/menu/popupMenuElement";

import { Disposable, DisposableMap, type IDisposable } from "../../../../base/common/lifecycle.ts";
import type { Uri } from "../../../../base/common/uri.ts";
import { isEmptyRange } from "../../../../editor/common/core/iRange.ts";
import { createSelection, selectionToRange } from "../../../../editor/common/core/iSelection.ts";
import type { IGutterContextMenu } from "../../../../editor/common/model/iGlyphMarginDecoration.ts";
import type { EditorViewState } from "../../../../editor/common/viewModel/editorViewState.ts";
import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import { joinMenuGroups } from "../../../../platform/actions/common/menuRegistry.ts";
import { type MenuService, MenuServiceDIToken } from "../../../../platform/actions/common/menuService.ts";
import { type CommandRegistry, CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import {
    type ContextMenuService,
    ContextMenuServiceDIToken,
} from "../../../../platform/contextview/browser/contextMenuService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { bindMenuEntry, runMenuEntry } from "../../../browser/parts/views/treeItemMenu.ts";
import {
    type NotificationService,
    NotificationServiceDIToken,
} from "../../../services/notification/browser/notificationService.ts";

// Upstream `contrib/codeEditor/browser/editorLineNumberMenu.ts`. Deviation: the menu opens on the `contextmenu` event
// (the release of the right button), as all of ours do, not on the press.

/** `TextEditorPane` matches structurally; the DI module does the binding. */
export interface ILineNumberMenuEditor {
    readonly uri: Uri;
    readonly view: TUIElement;
    readonly viewState: EditorViewState;
    onDidContextMenuGutter(listener: (event: IGutterContextMenu) => void): IDisposable;
}

export interface ILineNumberMenuEditorSource {
    /** The tabs' text editors of every group: no diff sides, no panels. */
    getEditors(): readonly ILineNumberMenuEditor[];
    onDidChangeEditors(listener: () => void): IDisposable;
}

/**
 * Upstream `IGutterActionsGenerator`: the built-in items of a line's menu that a `when` cannot express (the tests on
 * the line, its breakpoints). `line` is 0-based; an item pushed without a group goes to `navigation`.
 */
export type GutterActionsGenerator = (
    context: { readonly line: number; readonly editor: ILineNumberMenuEditor },
    result: { push(entry: MenuEntry, group?: string): void },
) => void;

/** The argument of an `editor/lineNumber/context` item's command (upstream's `{ lineNumber, uri }`). */
interface IEditorLineNumberMenuArg {
    /** 1-based. */
    readonly lineNumber: number;
    readonly uri: Uri;
}

export const EditorLineNumberSourceDIToken = token<ILineNumberMenuEditorSource>("EditorLineNumberSource");
export const EditorLineNumberContextMenuDIToken = token<EditorLineNumberContextMenu>("EditorLineNumberContextMenu");

/**
 * Upstream `EditorLineNumberContextMenu` with `GutterActionsRegistry`: a right click on a line's number or glyph lane
 * opens the line's menu — the generators' groups by name, then the groups of `editor/lineNumber/context` resolved with
 * the `editorLineNumber` key. A click on the number selects the line unless a non-empty selection touches it.
 */
export class EditorLineNumberContextMenu extends Disposable {
    public static dependencies = [
        EditorLineNumberSourceDIToken,
        MenuServiceDIToken,
        ContextMenuServiceDIToken,
        CommandRegistryDIToken,
        NotificationServiceDIToken,
    ] as const;

    private readonly generators = new Set<GutterActionsGenerator>();
    private readonly attached = this.register(new DisposableMap<ILineNumberMenuEditor>());

    public constructor(
        private readonly editors: ILineNumberMenuEditorSource,
        private readonly menus: MenuService,
        private readonly contextMenu: ContextMenuService,
        private readonly commands: CommandRegistry,
        private readonly notifications: NotificationService,
    ) {
        super();
        this.register(
            editors.onDidChangeEditors(() => {
                this.syncEditors();
            }),
        );
        this.syncEditors();
    }

    /** Upstream `GutterActionsRegistry.registerGutterActionsGenerator`. */
    public registerGutterActionsGenerator(generator: GutterActionsGenerator): IDisposable {
        this.generators.add(generator);
        return {
            dispose: () => {
                this.generators.delete(generator);
            },
        };
    }

    /** Upstream `show`: the menu of the line, also for a left click (`testing.defaultGutterClickAction`). */
    public show(editor: ILineNumberMenuEditor, event: IGutterContextMenu): void {
        const { line } = event;
        const groups: { group: string; entries: MenuEntry[] }[] = [];
        for (const generator of this.generators) {
            const collected = new Map<string, MenuEntry[]>();
            generator(
                { line, editor },
                {
                    push: (entry, group = "navigation") => {
                        const entries = collected.get(group) ?? [];
                        entries.push(entry);
                        collected.set(group, entries);
                    },
                },
            );
            for (const [group, entries] of collected) groups.push({ group, entries });
        }
        groups.sort((a, b) => a.group.localeCompare(b.group));

        const arg: IEditorLineNumberMenuArg = { lineNumber: line + 1, uri: editor.uri };
        for (const { group, entries } of this.menus.getEntryGroups(MenuId.EditorLineNumberContext, undefined, {
            editorLineNumber: line + 1,
        })) {
            groups.push({
                group,
                entries: entries.map((entry) =>
                    bindMenuEntry(entry, (item) => {
                        runMenuEntry(
                            item,
                            (id) => this.commands.execute(id, arg),
                            (message) => {
                                this.notifications.show({ severity: "error", message, modal: false, items: [] });
                            },
                        );
                    }),
                ),
            });
        }

        if (event.target === "lineNumbers") selectLineUnlessTouched(editor.viewState, line);

        const entries = joinMenuGroups(groups);
        this.contextMenu.showContextMenu({
            getOwner: () => editor.view,
            getAnchor: () => ({ screenX: event.screenX, screenY: event.screenY }),
            getEntries: () => entries,
        });
    }

    private syncEditors(): void {
        const open = new Set(this.editors.getEditors());
        for (const editor of [...this.attached.keys()]) {
            if (!open.has(editor)) this.attached.deleteAndDispose(editor);
        }
        for (const editor of open) {
            if (this.attached.has(editor)) continue;
            this.attached.set(
                editor,
                editor.onDidContextMenuGutter((event) => {
                    this.show(editor, event);
                }),
            );
        }
    }
}

/**
 * Upstream: unless a non-empty selection intersects the line (touching its start counts), the whole line is selected,
 * the caret at its end — before the menu shows, an empty one too.
 */
function selectLineUnlessTouched(viewState: EditorViewState, line: number): void {
    const touched = viewState.selections.some((selection) => {
        const range = selectionToRange(selection);
        return !isEmptyRange(range) && range.start.line <= line && range.end.line >= line;
    });
    if (touched) return;
    const length = viewState.document.getLineContent(line).length;
    viewState.selections = [createSelection(line, 0, line, length)];
}
