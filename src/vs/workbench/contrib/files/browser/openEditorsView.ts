import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import { ScrollBarDecorator } from "@tuidom/elements/scrollbar/scrollContainerElement";
import type { ITreeDataProvider, ITreeItem } from "@tuidom/elements/tree/iTreeDataProvider";
import type { TreeActivateOptions } from "@tuidom/elements/tree/treeViewElement";
import { TreeViewElement } from "@tuidom/elements/tree/treeViewElement";

import { getDirectoryLabel } from "../../../../base/common/labels.ts";
import type { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { IContextKeyContributor } from "../../../../platform/contextkey/common/contextKeyContributor.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import {
    type IProductIconService,
    NERD_FONT_ICONS,
    ProductIconServiceDIToken,
} from "../../../../platform/theme/common/productIconService.ts";
import type { IWorkspaceContextService } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { Component } from "../../../browser/component.ts";
import { EditorDecorations } from "../../../browser/parts/editor/editorDecorations.ts";
import { editorPaneIcon } from "../../../browser/parts/editor/editorPaneIcon.ts";
import type { IEditorPane } from "../../../browser/parts/editor/iEditorPane.ts";
import type { ViewsService } from "../../../browser/parts/views/viewsService.ts";
import { ViewsServiceDIToken } from "../../../browser/parts/views/viewsService.ts";
import {
    DecorationsServiceDIToken,
    type IDecorationsService,
} from "../../../services/decorations/common/decorations.ts";
import { DECORATIONS_SETTING } from "../../../services/decorations/common/decorationSettings.ts";
import type { EditorGroup } from "../../../services/editor/browser/editorGroupModel.ts";
import type { IEditorGroupsService } from "../../../services/editor/common/editorGroupsService.ts";
import { EditorGroupsServiceDIToken } from "../../../services/editor/common/editorGroupsService.ts";
import type { IEditorService } from "../../../services/editor/common/editorService.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import type { ThemeService } from "../../../services/themes/common/themeService.ts";
import { ThemeServiceDIToken } from "../../../services/themes/common/themeTokens.ts";

import { EXPLORER_VIEWLET_ID } from "./explorerComponent.ts";

export const OpenEditorsViewDIToken = token<OpenEditorsView>("OpenEditorsView");

/** Upstream's id (`OpenEditorsView.ID`). */
export const OPEN_EDITORS_VIEW_ID = "workbench.explorer.openEditorsView";

const VISIBLE_SETTING = "explorer.openEditors.visible";
const MIN_VISIBLE_SETTING = "explorer.openEditors.minVisible";
const SORT_ORDER_SETTING = "explorer.openEditors.sortOrder";
/** The tab strip's glyphs: ● marks a modified editor, × closes. */
const MODIFIED_GLYPH = "●";
const CLOSE_GLYPH = "×";

export interface IOpenEditorsGroupElement {
    readonly kind: "group";
    readonly group: EditorGroup;
    /** Upstream `IEditorGroup.label`: "Group N" by the group's position. */
    readonly label: string;
}

export interface IOpenEditorsEditorElement {
    readonly kind: "editor";
    readonly group: EditorGroup;
    readonly pane: IEditorPane;
}

export type OpenEditorsElement = IOpenEditorsGroupElement | IOpenEditorsEditorElement;

type SortOrder = "editorOrder" | "alphabetical" | "fullPath";

/** What the section needs from the editor service: tab names and closing with the unsaved-changes dialog. */
export type OpenEditorsEditorService = Pick<IEditorService, "displayName" | "closeEditor" | "closeAllEditors">;

function elementKey(element: OpenEditorsElement): string {
    return element.kind === "group"
        ? `group:${element.group.id}`
        : `editor:${element.group.id}:${element.pane.uri.toString()}`;
}

/** Upstream `compareFileNamesDefault`: numbers inside names compare by value. */
function compareNames(a: string, b: string): number {
    return a.localeCompare(b, undefined, { numeric: true });
}

/**
 * The OPEN EDITORS section of the Explorer (upstream `OpenEditorsView`): the tabs of every group, a
 * "Group N" row above each group's tabs once there are two or more. Hidden by default, like upstream.
 */
export class OpenEditorsView extends Component implements IContextKeyContributor {
    public static dependencies = [
        ViewsServiceDIToken,
        EditorGroupsServiceDIToken,
        EditorServiceDIToken,
        CommandRegistryDIToken,
        IConfigurationServiceDIToken,
        IWorkspaceContextServiceDIToken,
        DecorationsServiceDIToken,
        ThemeServiceDIToken,
        ProductIconServiceDIToken,
    ] as const;

    private readonly tree: TreeViewElement<OpenEditorsElement>;
    private readonly scrollBars: ScrollBarDecorator;
    private readonly decorations: EditorDecorations;
    // Stryker disable next-line ArrayDeclaration: the constructor's refresh() fills it before anything reads it
    private elements: OpenEditorsElement[] = [];

    public constructor(
        private readonly viewsService: ViewsService,
        private readonly groups: IEditorGroupsService,
        private readonly editors: OpenEditorsEditorService,
        private readonly commands: CommandRegistry,
        private readonly configurationService: IConfigurationService,
        private readonly workspace: IWorkspaceContextService,
        decorations: IDecorationsService,
        theme: ThemeService,
        private readonly icons: IProductIconService = NERD_FONT_ICONS,
    ) {
        super();
        this.decorations = this.register(
            new EditorDecorations(DECORATIONS_SETTING, { decorations, configuration: configurationService, theme }),
        );
        const provider: ITreeDataProvider<OpenEditorsElement> = {
            getTreeItem: (element) => this.treeItem(element),
            // Rows are not collapsible: the tree asks for the root's children only.
            getChildren: () => this.elements,
            getKey: elementKey,
        };
        this.tree = new TreeViewElement(provider, {
            leftPadding: 1,
            openOnSingleClick: () => configurationService.get("workbench.list.openMode") !== "doubleClick",
        });
        this.scrollBars = new ScrollBarDecorator(this.tree);
        // Upstream's list has no horizontal scroll (a long description is cut): a bar would eat one of the
        // rows the section is sized for.
        // Stryker disable next-line StringLiteral: "" is no policy and shows no bar either
        this.scrollBars.horizontalScrollBar = "never";
        this.scrollBars.id = "openEditorsView";
        this.tree.id = "openEditorsList";
        this.scrollBars.style = { fg: "sideBar.foreground", bg: "sideBar.background" };
        this.tree.onActivate = (element, options) => {
            this.open(element, options);
        };
        this.tree.onInlineAction = (element, index) => {
            this.runInlineAction(element, index);
        };
        // Upstream `list.onMouseMiddleClick`: closes the editor; a group row ignores it.
        this.tree.onMiddleClick = (element) => {
            if (element.kind === "editor") this.closeEditor(element);
        };

        viewsService.registerView({
            id: OPEN_EDITORS_VIEW_ID,
            containerId: EXPLORER_VIEWLET_ID,
            title: "OPEN EDITORS",
            // Above the file tree (upstream `order: 0`).
            order: 0,
            body: this.scrollBars,
            canToggleVisibility: true,
            canMoveView: true,
            hideByDefault: true,
            focus: () => {
                this.tree.focus();
            },
        });

        const refresh = (): void => {
            this.refresh();
        };
        this.register(groups.onDidChangeEditors(refresh));
        this.register(groups.onDidGroupsChange(refresh));
        // Another active group fires it too, with that group's active tab.
        this.register(groups.onDidChangeActivePane(refresh));
        this.register(workspace.onDidChangeWorkspaceFolders(refresh));
        this.register(icons.onDidChange(refresh));
        // Only the rows' look changes: the cursor stays where the user put it.
        this.register(
            this.decorations.onDidChange(() => {
                void this.tree.refresh();
            }),
        );
        this.register(
            configurationService.onDidChangeConfiguration((event) => {
                if (event.affectsConfiguration("explorer.openEditors")) this.refresh();
            }),
        );
        this.refresh();
    }

    // Stryker disable next-line BlockStatement: Component's contract; the section's body reaches the views service directly
    public get view(): TUIElement {
        return this.scrollBars;
    }

    public updateContextKeys(contextKeys: ContextKeyService, active: TUIElement | null): void {
        contextKeys.set("openEditorsFocus", this.containsFocus(active));
    }

    /** The row under the cursor (Delete closes it). */
    public getFocusedElement(): OpenEditorsElement | null {
        return this.tree.getSelectedNode();
    }

    public closeEditor(element: IOpenEditorsEditorElement): void {
        void this.editors.closeEditor(element.group, element.pane);
    }

    private containsFocus(active: TUIElement | null): boolean {
        for (let element = active; element !== null; element = element.getParent()) {
            if (element === this.scrollBars) return true;
        }
        return false;
    }

    private refresh(): void {
        this.elements = this.buildElements();
        this.updateSize();
        void this.tree.refresh().then(() => {
            // Upstream `focusActiveEditor`: the active tab of the active group is the selected row.
            const active = this.activeElement();
            if (active !== null) void this.tree.reveal([active]);
        });
    }

    private buildElements(): OpenEditorsElement[] {
        const groups = this.groups.groups;
        const showGroups = groups.length > 1;
        return groups.flatMap((group, index): OpenEditorsElement[] => {
            const editors = this.sorted(group).map((pane): OpenEditorsElement => ({ kind: "editor", group, pane }));
            return showGroups ? [{ kind: "group", group, label: `Group ${index + 1}` }, ...editors] : editors;
        });
    }

    /** Upstream `getElements`: `alphabetical` by tab name, `fullPath` non-file editors first, then by resource. */
    private sorted(group: EditorGroup): IEditorPane[] {
        const panes = [...group.getPanes()];
        const order = this.configurationService.get(SORT_ORDER_SETTING) as SortOrder;
        if (order === "alphabetical") {
            return panes.sort((a, b) => compareNames(this.editors.displayName(a), this.editors.displayName(b)));
        }
        if (order === "fullPath") {
            return panes.sort((a, b) => {
                const aFile = a.uri.scheme === "file";
                const bFile = b.uri.scheme === "file";
                if (aFile !== bFile) return aFile ? 1 : -1;
                // Stryker disable next-line MethodExpression: localeCompare orders letters case-insensitively, upper or lower alike
                return compareNames(a.uri.toString().toLowerCase(), b.uri.toString().toLowerCase());
            });
        }
        return panes;
    }

    private activeElement(): OpenEditorsElement | null {
        const pane = this.groups.activeGroup.activePane;
        // Stryker disable next-line ConditionalExpression: a group row has no pane to match
        return this.elements.find((element) => element.kind === "editor" && element.pane === pane) ?? null;
    }

    /**
     * Upstream `updateSize` for a vertical sidebar: min(visible, rows) rows, at most max(rows, minVisible)
     * — a few tabs take exactly their rows, many get `visible` rows and a scroll bar (the user may drag it
     * taller). The file tree gets the rest. `minVisible` slots stay pre-allocated (upstream only lets the
     * section grow to them; the setting's description promises them).
     */
    private updateSize(): void {
        // A value of the wrong type never gets here: the configuration service falls back to the default.
        const visible = this.configurationService.get(VISIBLE_SETTING);
        const minVisible = this.configurationService.get(MIN_VISIBLE_SETTING);
        const rows = this.elements.length;
        this.viewsService.setViewContentBounds(OPEN_EDITORS_VIEW_ID, {
            min: Math.max(Math.min(Math.max(visible, 1), rows), minVisible),
            max: Math.max(rows, minVisible),
        });
    }

    private treeItem(element: OpenEditorsElement): ITreeItem {
        if (element.kind === "group") {
            return {
                label: element.label,
                collapsible: false,
                actions: [
                    { label: "Save All in Group", icon: this.icons.codicon("save-all") },
                    { label: "Close Group", icon: this.icons.codicon("close-all") },
                ],
            };
        }
        const { pane, group } = element;
        const label = this.editors.displayName(pane);
        const icon = editorPaneIcon(pane, this.icons);
        const { labelColor, badge } = this.decorations.decorationOf(pane);
        return {
            label,
            labelColor,
            // The space keeps the letter off the edge, as in Explorer.
            badge: badge && `${badge} `,
            icon: icon?.icon,
            iconColor: icon?.color,
            description: this.descriptionOf(pane),
            // A preview tab is italic in the tab strip; the row follows it.
            italic: !group.isPinned(pane),
            collapsible: false,
            // Upstream: ● stays on a modified editor (cursor row too), × only under the mouse; a clean row shows ×
            // under the mouse and on the cursor/selected rows.
            // Stryker disable next-line StringLiteral: the label is not drawn, the glyph is
            actions: [{ label: "Close", icon: CLOSE_GLYPH, idleIcon: pane.isModified ? MODIFIED_GLYPH : undefined }],
        };
    }

    /**
     * Upstream's label description: the directory relative to its workspace folder, the absolute one outside;
     * nothing for an untitled or non-file editor, nor for a file right in the only folder.
     */
    private descriptionOf(pane: IEditorPane): string {
        return pane.uri.scheme === "file" ? getDirectoryLabel(pane.uri, this.workspace) : "";
    }

    /**
     * Upstream `list.onDidOpen`: a click activates the tab and keeps focus in the list, Enter and a double
     * click also pin it and move focus to the editor. A group row activates the group.
     */
    private open(element: OpenEditorsElement, { pinned, preserveFocus }: TreeActivateOptions): void {
        const { group } = element;
        if (element.kind === "group") {
            this.groups.focusGroup(group.id, { focus: !preserveFocus });
            return;
        }
        const index = group.getPanes().indexOf(element.pane);
        /* v8 ignore start -- defensive: rows are rebuilt on every editor change, a row's pane is in its group */
        // Stryker disable next-line ConditionalExpression: same as above, unreachable
        if (index < 0) return;
        /* v8 ignore stop */
        this.groups.focusGroup(group.id, { focus: false });
        if (pinned) group.pinPane(element.pane);
        group.activateTab(index, { focus: !preserveFocus });
    }

    private runInlineAction(element: OpenEditorsElement, index: number): void {
        if (element.kind === "editor") {
            this.closeEditor(element);
            return;
        }
        if (index === 0) {
            this.commands.execute("workbench.files.action.saveAllInGroup", element.group.id);
            return;
        }
        void this.editors.closeAllEditors(element.group);
    }
}
