import { Point } from "@tuidom/core/common/geometryPromitives";
import type { OverlayAnchorPosition } from "@tuidom/core/dom/overlayLayer";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import type { MenuEntry, MenuItemEntry } from "@tuidom/elements/menu/popupMenuElement";
import { ScrollBarDecorator } from "@tuidom/elements/scrollbar/scrollContainerElement";
import type { ITreeDataProvider, ITreeItem, ITreeLabelHighlight } from "@tuidom/elements/tree/iTreeDataProvider";
import { type TreeIndentGuides, TreeViewElement } from "@tuidom/elements/tree/treeViewElement";

import { CancellationTokenNone, type ICancellationToken } from "../../../base/common/cancellation.ts";
import { Emitter, type Event } from "../../../base/common/event.ts";
import { DisposableStore, type IDisposable } from "../../../base/common/lifecycle.ts";
import {
    type IMenuEntryGroup,
    joinMenuGroups,
    type ResolvedMenuEntry,
} from "../../../platform/actions/common/menuRegistry.ts";
import type { ILogger } from "../../../platform/log/common/iLogger.ts";
import type { IProductIconService } from "../../../platform/theme/common/productIconService.ts";
import { HeaderBodyViewElement } from "../../browser/parts/views/headerBodyViewElement.ts";
import {
    bindMenuEntry,
    INLINE_MENU_GROUP,
    inlineMenuActions,
    inlineMenuEntries,
    runMenuEntry,
} from "../../browser/parts/views/treeItemMenu.ts";
import { ViewMessageElement } from "../../browser/parts/views/viewMessageElement.ts";
import type { IShownDecoration } from "../../services/decorations/common/decorationSettings.ts";
import type {
    IManagedHoverTarget,
    ManagedHoverContent,
    ManagedHoverService,
} from "../../services/hover/browser/managedHoverService.ts";
import type { IExtensionTreeDataSource } from "../common/iExtensionTreeViewsSink.ts";
import type {
    IWireResolvedTreeItem,
    IWireTreeItem,
    IWireTreeItemHandleArg,
    IWireTreeViewRegistration,
    IWireTreeViewReveal,
    WireLabelHighlight,
} from "../common/treeViewWireTypes.ts";

import type { IWelcomeTree } from "./extensionViewWelcomes.ts";
import { type IRowIcon, isResourceIcon, resourceIconGlyph, themeIconGlyph } from "./themeIconGlyph.ts";

/** What a tree needs from the workbench; the adapter wires it to the services. */
export interface IExtensionTreeViewHost {
    /** `workbench.list.openMode`/`workbench.tree.expandMode`, read on every gesture as Explorer does. */
    readonly openOnSingleClick: () => boolean;
    readonly expandOnRowClick: () => boolean;
    /** `workbench.tree.renderIndentGuides`, read on every frame. */
    readonly renderIndentGuides: () => TreeIndentGuides;
    /** The setting changed: the rows are redrawn. */
    readonly onDidChangeRenderIndentGuides: Event<void>;
    /** Upstream `notificationService.error` for a row command that failed. */
    notifyError(message: string): void;
    /**
     * A `ThemeIcon` color is a token of the theme only if the theme has it (built-in or `contributes.colors`):
     * an unknown token, or one whose reference never resolves, would throw in the frame.
     */
    hasColor(token: string): boolean;
    /** `description: true`: the folder of the resource relative to its workspace folder, `""` at its root. */
    relativeDirectory(uri: string): string;
    /** `diode.icons.nerdFont`: the rows are redrawn when it changes. */
    readonly icons: IProductIconService;
    /** Upstream `WorkbenchHoverDelegate("mouse")`: the row under the mouse shows its {@link rowHover}; none — no popups. */
    readonly hover?: Pick<ManagedHoverService, "enter" | "leave" | "hide">;
    /**
     * `view/item/context` for a row (upstream `TreeMenus.getActions`): resolved with `view = <viewId>` and
     * `viewItem = <contextValue>` on top of the global keys, no `viewItem` for a row without a context value.
     */
    itemMenu(viewId: string, contextValue: string | undefined): readonly IMenuEntryGroup[];
    /** Its items or the keys their `when` reads changed: the inline buttons are redrawn. */
    readonly onDidChangeItemMenu: Event<void>;
    showContextMenu(owner: TUIElement, anchor: OverlayAnchorPosition, entries: MenuEntry[]): void;
    /** A menu item's command; a throw or a rejection becomes {@link notifyError}. */
    executeCommand(id: string, args: readonly unknown[]): unknown;
    /**
     * Upstream `ResourceLabel` with `fileDecorations`: what the decorations service knows of the resource now,
     * with the descendants' for a folder row; `explorer.decorations.colors`/`badges` already applied. The color
     * is a theme token, so a theme change repaints it without asking the provider again.
     */
    decoration(resourceUri: string, isFolder: boolean): IShownDecoration | undefined;
    /** A decoration or `explorer.decorations` changed: a tree showing an affected resource is redrawn. */
    readonly onDidChangeDecorations: Event<(resourceUri: string) => boolean>;
    readonly logger?: ILogger;
}

export type IExtensionTreeViewOptions = Pick<
    IWireTreeViewRegistration,
    "canSelectMany" | "manageCheckboxStateManually"
>;

/** The host's row: the handle is the key, the item is replaced in place on refresh, so the tree holds one object. */
export interface IExtensionTreeNode {
    readonly handle: string;
    item: IWireTreeItem;
}

/** Upstream `TreeItemCollapsibleState.Expanded`. */
const EXPANDED = 2;

const NO_CHILDREN: readonly IExtensionTreeNode[] = [];

/**
 * Upstream `CustomTreeView`: the section body of a contributed view whose extension registered a tree.
 * Rows come by handle from the subprocess ({@link IExtensionTreeDataSource}); the root is read when the
 * section is visible, children when a node expands. A refresh keeps the old rows until the answer
 * arrives, and expansion and the cursor survive it by handle (the tree's key).
 */
export class ExtensionTreeView implements IWelcomeTree, IDisposable {
    public readonly view: TUIElement;
    private readonly tree: TreeViewElement<IExtensionTreeNode>;
    private readonly message = new ViewMessageElement();
    private source: IExtensionTreeDataSource;
    private readonly nodes = new Map<string, IExtensionTreeNode>();
    /** The resources of the rows drawn so far: a decoration change about another resource redraws nothing. */
    private readonly drawnResources = new Set<string>();
    /**
     * The last answer per parent (`""` is the root): a failed request leaves the rows that were there,
     * also when the request is the new provider's after a re-registration.
     */
    private readonly lastChildren = new Map<string, readonly IExtensionTreeNode[]>();
    /** `Expanded` applies when a row first appears, not on every reread. */
    private readonly seen = new Set<string>();
    /**
     * Parents (`""` is the root) whose request failed during the current reread. The subprocess dropped
     * their subtree before asking the extension, so it would answer their expanded descendants with
     * nothing: those keep their last rows too.
     */
    private readonly failed = new Set<string>();
    /** For Collapse All: the tree keeps its expansion private. */
    private readonly expanded = new Map<string, IExtensionTreeNode>();
    private visible = false;
    private mouse = new Point(0, 0);
    /** The row the mouse entered last: whose tooltip the popup shows. */
    private hovered: IManagedHoverTarget | null = null;
    private hoveredNode: IExtensionTreeNode | null = null;
    /** The hovered row was redrawn: as upstream's new row element, it hovers anew on the next mouse move. */
    // Stryker disable next-line BooleanLiteral: equivalent — with no row hovered yet there is nothing to hover anew
    private rehover = false;
    /** The root has to be (re)read the next time the section is visible. */
    private stale = true;
    /** The latest root read: `reveal` and a refresh wait for it. */
    private loading: Promise<void> = Promise.resolve();
    private readonly subscriptions = new DisposableStore();
    /** Upstream `isTreeEmpty`: `true` until the first root answer, as upstream's `_isEmpty`. */
    private empty = true;
    private readonly onDidChangeWelcomeStateEmitter = new Emitter<void>();
    public readonly onDidChangeWelcomeState = this.onDidChangeWelcomeStateEmitter.event;

    public constructor(
        public readonly viewId: string,
        source: IExtensionTreeDataSource,
        private options: IExtensionTreeViewOptions,
        private readonly host: IExtensionTreeViewHost,
    ) {
        this.source = source;
        const provider: ITreeDataProvider<IExtensionTreeNode> = {
            getTreeItem: (node) => this.toTreeItem(node.item),
            getChildren: (node) => this.loadChildren(node),
            getKey: (node) => node.handle,
        };
        // The same 1-column indent and gestures as Explorer; a row with a command opens on click and expands
        // only by its chevron, as does one with a checkbox (upstream `!!e.command || !!e.checkbox || …`).
        this.tree = new TreeViewElement(provider, {
            leftPadding: 1,
            expandOnlyOnTwistieClick: ({ item }) =>
                item.command !== undefined || item.checked !== undefined || !host.expandOnRowClick(),
            openOnSingleClick: () => host.openOnSingleClick(),
            renderIndentGuides: () => host.renderIndentGuides(),
        });
        const scrollBars = new ScrollBarDecorator(this.tree);
        scrollBars.style = { fg: "sideBar.foreground", bg: "sideBar.background" };
        this.view = new HeaderBodyViewElement(this.message, scrollBars);
        this.view.id = `extensionTreeView-${viewId.replaceAll(".", "-")}`;

        this.tree.onActivate = (node) => {
            void this.runCommand(node);
        };
        this.tree.onExpandedChanged = (node, isExpanded) => {
            if (isExpanded) this.expanded.set(node.handle, node);
            else this.expanded.delete(node.handle);
            this.source.setExpanded(node.handle, isExpanded);
        };
        this.tree.onContextMenu = (node, screenX, screenY) => {
            this.showContextMenu(node, { screenX, screenY });
        };
        this.tree.onInlineAction = (node, index) => {
            this.runInlineAction(node, index);
        };
        this.tree.onToggleCheckbox = (node) => {
            this.toggleCheckbox(node);
        };
        this.tree.onSelect = (node) => {
            const selected = this.options.canSelectMany ? this.tree.getSelectedNodes() : [node];
            this.source.setSelection(
                selected.map((entry) => entry.handle),
                node.handle,
            );
        };
        // Runs before `onHover`: the tree looks for the row in the event's default action.
        this.tree.addEventListener("mousemove", (event) => {
            this.mouse = new Point(event.screenX, event.screenY);
            if (this.rehover) this.hoverRow(this.hoveredNode);
        });
        this.tree.onHover = (node) => {
            this.hoverRow(node);
        };
        this.tree.addEventListener("mousedown", () => {
            this.hideHover();
        });
        // The glyphs are baked into the rows: they are rebuilt, the subprocess is not asked.
        const redraw = (): void => {
            this.tree.rerender();
        };
        this.subscriptions.add(host.icons.onDidChange(redraw));
        this.subscriptions.add(
            host.onDidChangeRenderIndentGuides(() => {
                this.tree.markDirty();
            }),
        );
        this.subscriptions.add(host.onDidChangeItemMenu(redraw));
        this.subscriptions.add(
            host.onDidChangeDecorations((affects) => {
                if (this.hasResource(affects)) redraw();
            }),
        );
    }

    public dispose(): void {
        this.hideHover();
        this.subscriptions.dispose();
        this.onDidChangeWelcomeStateEmitter.dispose();
    }

    /** Upstream `TreeViewPane.shouldShowWelcome`: an empty root and no message. */
    public shouldShowWelcome(): boolean {
        return this.empty && this.message.getText() === "";
    }

    /** A repeated registration: the new provider answers, the tree rereads, expansion stays by handle. */
    public setSource(source: IExtensionTreeDataSource, options: IExtensionTreeViewOptions): void {
        this.source = source;
        this.options = options;
        // The new subprocess-side view starts hidden: tell it the truth.
        if (this.visible) source.setVisible(true);
        void this.refreshRoot();
    }

    public setVisible(visible: boolean): void {
        if (this.visible === visible) return;
        this.visible = visible;
        this.source.setVisible(visible);
        this.hideHover();
        if (visible && this.stale) void this.loadRoot();
    }

    /** `undefined` — the root. Rows not in the tree are ignored, as upstream. */
    public async refresh(items: readonly IWireTreeItem[] | undefined): Promise<void> {
        // Upstream redraws the rows, and a row's hover goes with its element.
        this.hideHover();
        await this.reread(items);
        this.rehover = true;
    }

    private async reread(items: readonly IWireTreeItem[] | undefined): Promise<void> {
        if (items === undefined) {
            await this.refreshRoot();
            return;
        }
        for (const item of items) {
            const node = this.nodes.get(item.previousHandle ?? item.handle);
            if (node === undefined) continue;
            const toggled = node.item.checked !== item.checked;
            node.item = item;
            // Upstream redraws the parents that followed and tells the extension nothing: the change was its own.
            if (toggled) this.checkParents(node);
        }
        // Stryker disable next-line ConditionalExpression: equivalent, forget(undefined) deletes nothing and returns false
        const rekeyed = items.filter((item) => item.previousHandle !== undefined && this.forget(item.previousHandle));
        // Not read yet: the rows are drawn from the updated items when the section shows.
        if (this.stale) return;
        for (const item of items) {
            const node = this.nodes.get(item.handle);
            if (node === undefined) continue;
            this.failed.clear();
            await this.tree.refresh(node);
        }
        // Upstream `getItemsToRefresh`: the tree keys rows by handle, so a row under a new one comes from its parent.
        for (const parentHandle of new Set(rekeyed.map((item) => item.parentHandle))) {
            await this.tree.refresh(this.rowOf(parentHandle));
        }
    }

    /** `false` — the host has no such row: it isn't in the tree, and is ignored as upstream. */
    private forget(handle: string): boolean {
        this.expanded.delete(handle);
        // Stryker disable next-line all: frees memory only, expanding a row rereads and overwrites its children
        this.lastChildren.delete(handle);
        return this.nodes.delete(handle);
    }

    public setMessage(message: string): void {
        const before = this.shouldShowWelcome();
        this.message.setText(message);
        if (this.shouldShowWelcome() !== before) this.onDidChangeWelcomeStateEmitter.fire();
    }

    public getMessage(): string {
        return this.message.getText();
    }

    /** Upstream `CollapseAllAction`. */
    public async collapseAll(): Promise<void> {
        for (const node of [...this.expanded.values()]) await this.tree.toggleExpand(node);
    }

    public focus(): void {
        this.tree.focus();
    }

    public get treeElement(): TreeViewElement<IExtensionTreeNode> {
        return this.tree;
    }

    /** The section was opened by the caller; this expands the ancestors, places the cursor and expands the item. */
    public async reveal(request: IWireTreeViewReveal): Promise<void> {
        if (this.stale) void this.loadRoot();
        await this.loading;
        if (request.item !== undefined) {
            const chain = [...request.parentChain, request.item].map(
                // A known row is drawn as it is: its checkbox may have followed another one since.
                (item) => this.nodes.get(item.handle) ?? this.nodeFor(item),
            );
            await this.tree.reveal(chain);
            // `true` is one level, a number is that many, `false` none.
            await this.expandLevels([chain[chain.length - 1]], Number(request.expand));
        }
        if (request.focus) this.focus();
    }

    private async expandLevels(nodes: readonly IExtensionTreeNode[], levels: number): Promise<void> {
        if (levels <= 0) return;
        const collapsible = nodes.filter((node) => node.item.collapsibleState !== 0);
        await this.tree.expandElements(collapsible);
        const children = collapsible.flatMap((node) => this.lastChildren.get(node.handle) ?? NO_CHILDREN);
        await this.expandLevels(children, levels - 1);
    }

    private refreshRoot(): Promise<void> {
        this.stale = true;
        return this.visible ? this.loadRoot() : Promise.resolve();
    }

    private loadRoot(): Promise<void> {
        this.stale = false;
        this.failed.clear();
        this.loading = this.tree.refresh();
        return this.loading;
    }

    /**
     * Upstream `onContextMenu`: the row's menu without its inline group; for a row in a selection of several,
     * only the items every selected row has. No items — no menu.
     */
    private showContextMenu(node: IExtensionTreeNode, anchor: OverlayAnchorPosition): void {
        const selection = this.selectionOf(node);
        // The clicked row is in the selection: intersecting with its own menu changes nothing.
        const menus = (selection ?? []).map((target) => this.menuGroups(target.item, false));
        const groups = this.menuGroups(node.item, false)
            .map((group) => ({
                group: group.group,
                entries: group.entries.filter((entry) => menus.every((menu) => hasEntry(menu, entry))),
            }))
            .filter((group) => group.entries.length > 0);
        const args =
            selection === null
                ? [this.rowArg(node)]
                : [this.rowArg(node), selection.map((target) => this.rowArg(target))];
        const entries = joinMenuGroups(groups).map((entry) => this.bindEntry(entry, args));
        if (entries.length === 0) return;
        this.host.showContextMenu(this.tree, anchor, entries);
    }

    /** Resolved again on the click, as upstream's buttons: the item under the glyph runs with its row's element. */
    private runInlineAction(node: IExtensionTreeNode, index: number): void {
        const entry = inlineMenuEntries(this.menuGroups(node.item, true)).at(index);
        // A glyph drawn before the menu changed.
        if (entry === undefined) return;
        this.runEntry(entry, [this.rowArg(node)]);
    }

    private menuGroups(item: IWireTreeItem, inline: boolean): IMenuEntryGroup[] {
        return this.host
            .itemMenu(this.viewId, item.contextValue)
            .filter((group) => (group.group === INLINE_MENU_GROUP) === inline);
    }

    /** Upstream `MultipleSelectionActionRunner`: a selection of several counts only when the row is in it. */
    private selectionOf(node: IExtensionTreeNode): readonly IExtensionTreeNode[] | null {
        if (!this.options.canSelectMany) return null;
        const selected = this.tree.getSelectedNodes();
        // Stryker disable next-line ConditionalExpression,LogicalOperator: the tree widget moves the selection to a row right-clicked outside it; kept as upstream for a cursor outside the selection
        return selected.length > 1 && selected.includes(node) ? selected : null;
    }

    /** The subprocess turns it back into the provider's element. */
    private rowArg(node: IExtensionTreeNode): IWireTreeItemHandleArg {
        return { $treeViewId: this.viewId, $treeItemHandle: node.handle };
    }

    /** The registry's entry runs the command without the row; ours passes it and reports a failure. */
    private bindEntry(entry: MenuEntry, args: readonly unknown[]): MenuEntry {
        return bindMenuEntry(entry, (item) => {
            this.runEntry(item, args);
        });
    }

    private runEntry(entry: MenuItemEntry, args: readonly unknown[]): void {
        runMenuEntry(
            entry,
            (id) => this.host.executeCommand(id, args),
            (message) => {
                this.host.notifyError(message);
            },
        );
    }

    /** Upstream `TreeRenderer.updateCheckboxes`: the row, then the ones that follow it, in one event. */
    private toggleCheckbox(node: IExtensionTreeNode): void {
        setChecked(node, node.item.checked !== true);
        this.reportCheckboxes([node, ...this.checkChildren(node), ...this.checkParents(node)]);
        this.tree.rerender();
    }

    private reportCheckboxes(nodes: readonly IExtensionTreeNode[]): void {
        this.source.setCheckboxState(nodes.map(({ handle, item }) => ({ handle, checked: item.checked === true })));
    }

    /** Upstream `setCascadingCheckboxUpdates`, down: the loaded children take the row's state; returns the changed. */
    private checkChildren(node: IExtensionTreeNode): IExtensionTreeNode[] {
        const checked = node.item.checked === true;
        return this.checkable(node).flatMap((child) => {
            if (child.item.checked === checked) return [];
            setChecked(child, checked);
            return [child, ...this.checkChildren(child)];
        });
    }

    /** Up: a parent is checked while every child with a checkbox is; returns the changed. */
    private checkParents(node: IExtensionTreeNode): IExtensionTreeNode[] {
        const parent = this.rowOf(node.item.parentHandle);
        if (node.item.checked === undefined || parent?.item.checked === undefined) return [];
        const siblings = this.checkable(parent);
        const checked = siblings.every((child) => child.item.checked);
        if (siblings.length === 0 || parent.item.checked === checked) return [];
        setChecked(parent, checked);
        return [parent, ...this.checkParents(parent)];
    }

    /** The loaded children whose checkbox follows the row's; none when the extension manages them itself. */
    private checkable(node: IExtensionTreeNode): readonly IExtensionTreeNode[] {
        if (this.options.manageCheckboxStateManually) return NO_CHILDREN;
        return (this.lastChildren.get(node.handle) ?? NO_CHILDREN).filter((child) => child.item.checked !== undefined);
    }

    private async loadChildren(parent: IExtensionTreeNode | undefined): Promise<IExtensionTreeNode[]> {
        const key = parent?.handle ?? "";
        if (this.underFailure(parent)) return [...(this.lastChildren.get(key) ?? NO_CHILDREN)];
        const source = this.source;
        let items: readonly IWireTreeItem[];
        try {
            items = await source.getChildren(parent?.handle);
        } catch (err: unknown) {
            this.logError(err);
            this.failed.add(key);
            return [...(this.lastChildren.get(key) ?? NO_CHILDREN)];
        }
        // A newer registration replaced the provider while this one answered.
        if (source !== this.source) return [...(this.lastChildren.get(key) ?? NO_CHILDREN)];
        const children = items.map((item) => this.nodeFor(item));
        this.lastChildren.set(key, children);
        if (parent === undefined) this.setEmpty(children.length === 0);
        // Upstream `findCheckboxesUpdated`: what a checked row loads comes checked, and the extension hears of it.
        const followed =
            parent?.item.checked === true ? this.checkable(parent).filter((child) => child.item.checked === false) : [];
        for (const child of followed) setChecked(child, true);
        if (followed.length > 0) this.reportCheckboxes(followed);
        const firstExpanded = children.filter((node) => {
            const fresh = !this.seen.has(node.handle);
            this.seen.add(node.handle);
            return fresh && node.item.collapsibleState === EXPANDED;
        });
        // After the tree has taken these children: it expands a row it already lists.
        queueMicrotask(() => {
            void this.tree.expandElements(firstExpanded);
        });
        return children;
    }

    private setEmpty(empty: boolean): void {
        const before = this.shouldShowWelcome();
        this.empty = empty;
        if (this.shouldShowWelcome() !== before) this.onDidChangeWelcomeStateEmitter.fire();
    }

    /** The root or an ancestor of the row failed in this reread. */
    private underFailure(node: IExtensionTreeNode | undefined): boolean {
        if (node === undefined) return false;
        if (this.failed.has("")) return true;
        let handle = node.item.parentHandle;
        while (handle !== undefined) {
            if (this.failed.has(handle)) return true;
            // Stryker disable next-line OptionalChaining: equivalent — every listed row's parent is listed too
            handle = this.nodes.get(handle)?.item.parentHandle;
        }
        return false;
    }

    /** `undefined` — the root, or a row the tree doesn't have. */
    private rowOf(handle: string | undefined): IExtensionTreeNode | undefined {
        // Stryker disable next-line ConditionalExpression: the guard is for the type, nodes.get(undefined) is undefined
        return handle === undefined ? undefined : this.nodes.get(handle);
    }

    private nodeFor(item: IWireTreeItem): IExtensionTreeNode {
        const known = this.nodes.get(item.handle);
        if (known !== undefined) {
            known.item = item;
            return known;
        }
        const node: IExtensionTreeNode = { handle: item.handle, item };
        this.nodes.set(item.handle, node);
        return node;
    }

    /** Upstream `resolveCommand`: a row that came without a command may get one from `resolveTreeItem`. */
    private async runCommand(node: IExtensionTreeNode): Promise<void> {
        const command = node.item.command ?? (await this.resolve(node, CancellationTokenNone)).command;
        if (command === undefined) return;
        try {
            await this.source.executeCommand(node.handle);
        } catch (err: unknown) {
            this.host.notifyError(err instanceof Error ? err.message : String(err));
        }
    }

    /** Upstream `ResolvableTreeItem`: the fields the row came without. A failure is an Output line and no fields. */
    private async resolve(node: IExtensionTreeNode, token: ICancellationToken): Promise<IWireResolvedTreeItem> {
        const { item } = node;
        try {
            const resolved = (await this.source.resolve?.(node.handle, token)) ?? {};
            // A row refreshed meanwhile is to be resolved anew.
            if (!token.isCancellationRequested && node.item === item) {
                node.item = {
                    ...item,
                    tooltip: item.tooltip ?? resolved.tooltip,
                    command: item.command ?? resolved.command,
                };
            }
            return resolved;
        } catch (err: unknown) {
            // A provider that gives up on a cancelled request usually throws.
            if (!token.isCancellationRequested) this.logError(err);
            return {};
        }
    }

    private hoverRow(node: IExtensionTreeNode | null): void {
        this.hoveredNode = node;
        this.rehover = false;
        if (node === null) {
            this.host.hover?.leave(this.hovered);
            return;
        }
        const anchor = (): Point => this.mouse;
        this.hovered =
            this.source.resolve === undefined || node.item.tooltip !== undefined
                ? { content: rowHover(node.item), anchor }
                : {
                      content: undefined,
                      resolve: async (token) => (await this.resolve(node, token)).tooltip,
                      anchor,
                  };
        this.host.hover?.enter(this.hovered);
    }

    private logError(err: unknown): void {
        this.host.logger?.error(`tree view "${this.viewId}": ${err instanceof Error ? err.message : String(err)}`);
    }

    private hideHover(): void {
        this.host.hover?.hide(this.hovered);
    }

    /** A resource a row was drawn with is affected by the change. */
    private hasResource(affects: (resourceUri: string) => boolean): boolean {
        for (const uri of this.drawnResources) {
            if (affects(uri)) return true;
        }
        return false;
    }

    private toTreeItem(item: IWireTreeItem): ITreeItem {
        const icon = iconOf(item, this.host);
        // Upstream decorates only through the resource label: a row without `resourceUri` has none.
        const decoration = item.resourceUri === undefined ? undefined : this.decorationOf(item.resourceUri, item);
        return {
            label: item.label,
            labelHighlights: item.labelHighlights && visibleHighlights(item.label, item.labelHighlights),
            collapsible: item.collapsibleState !== 0,
            // Upstream opens every row and looks for a command then, a resolvable one may turn out to have it.
            openable: item.command !== undefined || this.source.resolve !== undefined,
            checked: item.checked,
            icon: icon?.glyph,
            iconColor: icon?.color,
            description: this.descriptionOf(item),
            actions: inlineMenuActions(this.menuGroups(item, true)),
            labelColor: decoration?.color,
            // The space keeps the letter off the edge, as in Explorer.
            badge: decoration?.badge && `${decoration.badge} `,
        };
    }

    /** A color the theme lacks is dropped, as a `ThemeIcon`'s: an unknown token would throw in the frame. */
    private decorationOf(resourceUri: string, item: IWireTreeItem): IShownDecoration | undefined {
        this.drawnResources.add(resourceUri);
        const shown = this.host.decoration(resourceUri, isFolderRow(item));
        if (shown === undefined) return undefined;
        const { color, badge } = shown;
        // Stryker disable next-line ConditionalExpression: equivalent — no theme has an `undefined` token, the row is uncolored either way
        return { color: color !== undefined && this.host.hasColor(color) ? color : undefined, badge };
    }

    /** `undefined` and `""` are no description. */
    private descriptionOf(item: IWireTreeItem): string | undefined {
        if (typeof item.description === "string") return item.description;
        if (item.description === true && item.resourceUri !== undefined) {
            return this.host.relativeDirectory(item.resourceUri);
        }
        return undefined;
    }
}

function setChecked(node: IExtensionTreeNode, checked: boolean): void {
    node.item = { ...node.item, checked };
}

/**
 * Upstream `treeView.ts` `renderElement`: a negative bound counts from the end of the label, a range past the end
 * is dropped, a reversed one is turned around.
 */
function visibleHighlights(label: string, ranges: readonly WireLabelHighlight[]): ITreeLabelHighlight[] {
    const fromStart = (offset: number): number => (offset < 0 ? label.length + offset : offset);
    return ranges
        .map(([from, to]) => ({ start: fromStart(from), end: fromStart(to) }))
        .filter(({ start, end }) => start < label.length && end <= label.length)
        .map(({ start, end }) => ({ start: Math.min(start, end), end: Math.max(start, end) }));
}

/** Upstream `filterNonUniversalActions` compares action ids: an item by its command, a submenu by its label. */
function hasEntry(groups: readonly IMenuEntryGroup[], entry: ResolvedMenuEntry): boolean {
    const key = entryKey(entry);
    return groups.some((group) => group.entries.some((other) => entryKey(other) === key));
}

/** A group holds items and submenus; separators only come from joining groups. */
function entryKey(entry: ResolvedMenuEntry): string {
    return entry.type === "submenu" ? `submenu:${entry.label}` : `command:${String((entry as MenuItemEntry).id)}`;
}

/** Upstream `getHover`: no tooltip is the label, but not for a row with a resource; `""` is no hover. */
function rowHover(item: IWireTreeItem): ManagedHoverContent | undefined {
    if (item.tooltip !== undefined) return item.tooltip;
    return item.resourceUri === undefined ? item.label : undefined;
}

/**
 * Decision 2026-10-24: a `ThemeIcon` is its codicon glyph, its color a theme token; a row with only a
 * `resourceUri` (or `ThemeIcon.File`/`Folder` with one) gets the file icon as in Explorer, where a folder
 * has none; an SVG/PNG `iconPath` can't be drawn in a terminal.
 */
function iconOf(item: IWireTreeItem, host: IExtensionTreeViewHost): IRowIcon | null {
    const { themeIcon, resourceUri } = item;
    if (resourceUri !== undefined && (themeIcon === undefined || isResourceIcon(themeIcon))) {
        return resourceIconGlyph(resourceUri, isFolderRow(item), host.icons);
    }
    // The tree draws an empty glyph as no icon.
    return themeIcon === undefined ? null : themeIconGlyph(themeIcon, host.icons, (token) => host.hasColor(token));
}

/** Upstream `getFileKind`: `ThemeIcon.File`/`Folder` decide, otherwise a row that expands is a folder. */
function isFolderRow(item: IWireTreeItem): boolean {
    const { themeIcon } = item;
    if (themeIcon !== undefined && isResourceIcon(themeIcon)) return themeIcon.id === "folder";
    return item.collapsibleState !== 0;
}
