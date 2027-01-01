// Tree view wire types (upstream `ITreeItem`/`MainThreadTreeViewsShape` in `extHost.protocol.ts`); the host
// parses them in `services/extensions/node/treeViewWireParsers.ts`.

import type { IWireMarkdownString } from "./wireTypes.ts";

/** `vscode.TreeItemCollapsibleState`: 0 — a leaf, 1 — collapsed, 2 — expanded on first show. */
export type WireTreeItemCollapsibleState = 0 | 1 | 2;

/** `[start, end)` in code units of the label; negative counts from its end. */
export type WireLabelHighlight = readonly [number, number];

/** `color` is the `ThemeColor` id, a theme token name. */
export interface IWireThemeIcon {
    readonly id: string;
    readonly color?: string;
}

/**
 * One row, as upstream: the extension's element never leaves the subprocess, the host knows it by `handle`
 * (`1/<TreeItem.id>` or a generated `<parentHandle>/<index>:<label>`).
 */
export interface IWireTreeItem {
    readonly handle: string;
    /**
     * Only in `treeView.refresh`, when the refreshed row got a new handle (a row without an `id` is keyed by its
     * label): the host knows it by this one. Upstream keys `$refresh` by the old handle.
     */
    readonly previousHandle?: string;
    readonly parentHandle?: string;
    /** Already resolved: `TreeItemLabel.label`, or the `resourceUri` basename when there is no label. */
    readonly label: string;
    /** `TreeItemLabel.highlights` as the extension gave them; the host normalizes them against the label. */
    readonly labelHighlights?: readonly WireLabelHighlight[];
    /** `true` is upstream's "the `resourceUri` path": the host renders it relative to the workspace. */
    readonly description?: string | boolean;
    readonly collapsibleState: WireTreeItemCollapsibleState;
    readonly themeIcon?: IWireThemeIcon;
    /** `uri.toString()`. */
    readonly resourceUri?: string;
    /**
     * `TreeItem.tooltip`, `""` included (upstream's "no hover"); absent, the host shows the label, or asks for it when
     * the view {@link IWireTreeViewRegistration.hasResolve}. A markdown label (proposed upstream) is its own tooltip
     * in a view that has no resolve: `label` carries only its text.
     */
    readonly tooltip?: string | IWireMarkdownString;
    readonly contextValue?: string;
    /** `TreeItem.checkboxState`; none — the row has no checkbox. Its tooltip and accessibility information stay behind. */
    readonly checked?: boolean;
    /** Only the title: the command runs in the subprocess (`treeView.executeCommand`), its arguments stay there. */
    readonly command?: { readonly id: string; readonly title: string };
}

/** Upstream's "resolvable elements. Currently only tooltip and command". */
export type IWireResolvedTreeItem = Pick<IWireTreeItem, "tooltip" | "command">;

/** Upstream `$registerTreeViewDataProvider` options; drag and drop is not supported. */
export interface IWireTreeViewRegistration {
    readonly viewId: string;
    readonly showCollapseAll: boolean;
    readonly canSelectMany: boolean;
    /** The extension keeps parents and children in step itself: a toggle changes one row only. */
    readonly manageCheckboxStateManually: boolean;
    /**
     * Upstream `$hasResolve`: the provider has a `resolveTreeItem`, so a row without a tooltip or a command asks for
     * them (`treeView.resolve`).
     */
    readonly hasResolve?: boolean;
    /** Who registered: the host names it in an Output line about a view that is not contributed. */
    readonly extensionId?: string;
}

export interface IWireTreeViewId {
    readonly viewId: string;
}

/** No `items`: the root is reread. With `items`: their rows are replaced and their subtrees reread. */
export interface IWireTreeViewRefresh {
    readonly viewId: string;
    readonly items?: readonly IWireTreeItem[];
}

export interface IWireTreeViewMessage {
    readonly viewId: string;
    readonly message: string;
}

export interface IWireTreeViewTitle {
    readonly viewId: string;
    readonly title?: string;
    readonly description?: string;
}

/** Upstream `$setBadge`; the tooltip stays in the subprocess, there is nowhere to show it. */
export interface IWireTreeViewBadge {
    readonly viewId: string;
    /** 0 — no badge. */
    readonly value: number;
}

/** Upstream `$reveal`: `item` with its ancestors from the root; no `item` — only focus/selection of the view. */
export interface IWireTreeViewReveal {
    readonly viewId: string;
    readonly item?: IWireTreeItem;
    readonly parentChain: readonly IWireTreeItem[];
    readonly select: boolean;
    readonly focus: boolean;
    /** `true` or a number of levels below the item, as `TreeView.reveal`'s `expand`. */
    readonly expand: boolean | number;
}

/** No `parentHandle` — the root. */
export interface IWireTreeViewGetChildren {
    readonly viewId: string;
    readonly parentHandle?: string;
}

/**
 * Upstream `TreeViewItemHandleArg`: a `view/item/context` command's argument for a row. The subprocess turns it
 * back into the provider's element before the command runs (`extHostTreeViews` `processArgument`).
 */
export interface IWireTreeItemHandleArg {
    readonly $treeViewId: string;
    readonly $treeItemHandle: string;
}

export interface IWireTreeViewItemRef {
    readonly viewId: string;
    readonly handle: string;
}

export interface IWireTreeViewVisibility {
    readonly viewId: string;
    readonly visible: boolean;
}

export interface IWireTreeViewExpansion {
    readonly viewId: string;
    readonly handle: string;
    readonly expanded: boolean;
}

export interface IWireTreeItemCheckboxUpdate {
    readonly handle: string;
    readonly checked: boolean;
}

/** Upstream `$changeCheckboxState`: the row the person toggled first, then the ones that followed it. */
export interface IWireTreeViewCheckboxes {
    readonly viewId: string;
    readonly items: readonly IWireTreeItemCheckboxUpdate[];
}

export interface IWireTreeViewSelection {
    readonly viewId: string;
    readonly handles: readonly string[];
    readonly focusedHandle?: string;
}
