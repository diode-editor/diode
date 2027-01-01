import type * as vscode from "vscode";

import { CancellationTokenNone, type ICancellationToken } from "../../../base/common/cancellation.ts";

import type { SubprocessRpc } from "./extHostProtocol.ts";
import { tooltipField } from "./extHostTypeConverters.ts";
import type {
    IWireResolvedTreeItem,
    IWireTreeItem,
    IWireTreeItemCheckboxUpdate,
    IWireTreeItemHandleArg,
    IWireTreeViewReveal,
    WireLabelHighlight,
    WireTreeItemCollapsibleState,
} from "./treeViewWireTypes.ts";
import { callWithVscodeToken } from "./vscodeCancellation.ts";
import type { ExtensionOwner } from "./vscodeHostContext.ts";
import {
    DisposableImpl,
    EventEmitter,
    MarkdownString,
    ThemeIcon,
    TreeItemCheckboxState,
    TreeItemCollapsibleState,
} from "./vscodeTypes.ts";
import { isNumberPair } from "./wireTypes.ts";

/**
 * Upstream `extHostTreeViews.ts`: the extension's elements live only here, the host gets rows by
 * handle (`$getChildren`), and `onDidChangeTreeData` becomes `treeView.refresh` — debounced like
 * upstream (`Event.debounce(…, 200, leading)`): the first change goes at once, the ones that follow
 * within the window go together.
 *
 * Deviations: no drag and drop and `activeItem`; `title` reads `undefined` until the extension sets it
 * (upstream starts from the contributed view name, which the host shows anyway).
 */

/** `TreeView.reveal` options (an inline type in `vscode.d.ts`). */
type IRevealOptions = Parameters<vscode.TreeView<unknown>["reveal"]>[1];

const LABEL_HANDLE_PREFIX = "0";
const ID_HANDLE_PREFIX = "1";

/** Upstream's debounce window. */
export const TREE_REFRESH_DELAY_MS = 200;

export interface ITreeViewMembers {
    registerTreeDataProvider: <T>(viewId: string, treeDataProvider: vscode.TreeDataProvider<T>) => vscode.Disposable;
    createTreeView: <T>(viewId: string, options: vscode.TreeViewOptions<T>) => vscode.TreeView<T>;
    /**
     * Upstream's argument processor: a host command argument naming a row (or an array of them, the
     * selection) becomes the provider's element; anything else passes through.
     */
    processArgument: (arg: unknown) => unknown;
}

export interface IExtHostTreeViewsOptions {
    /** `vscode.commands.executeCommand`: a row's command may be the extension's own or the host's. */
    readonly executeCommand: (id: string, ...args: unknown[]) => Thenable<unknown>;
    readonly owner?: ExtensionOwner;
    readonly refreshDelayMs?: number;
}

/** The command as the extension gave it: its arguments stay here. */
type IResolvedFields = Pick<IWireResolvedTreeItem, "tooltip"> & Pick<vscode.TreeItem, "command">;

interface ITreeNode<T> {
    item: IWireTreeItem;
    readonly element: T;
    extensionItem: vscode.TreeItem;
    /** As `getTreeItem` gave it: `resolveTreeItem` may write another one into the same {@link extensionItem}. */
    command: vscode.Command | undefined;
    /** The answer of `resolveTreeItem`, asked once until the row is refreshed. */
    resolved: IResolvedFields | undefined;
    readonly parent: ITreeNode<T> | undefined;
    children: ITreeNode<T>[] | undefined;
    /** Upstream `_childrenFetchTokens`: the latest fetch of the children; an overtaken one registers nothing. */
    fetchToken: object | undefined;
}

/** The view registered last under the id answers the host (a re-registration replaces it, as upstream). */
export function createExtHostTreeViews(rpc: SubprocessRpc, options: IExtHostTreeViewsOptions): ITreeViewMembers {
    const views = new Map<string, ExtHostTreeView<unknown>>();

    const viewOf = (viewId: string): ExtHostTreeView<unknown> => {
        const view = views.get(viewId);
        if (view === undefined) throw new Error(`No tree view with id '${viewId}' registered.`);
        return view;
    };

    rpc.handleRequest("treeView.getChildren", async (params) => {
        const { viewId, parentHandle } = params as { viewId: string; parentHandle?: string };
        return await viewOf(viewId).getChildren(parentHandle);
    });
    rpc.handleRequest("treeView.executeCommand", async (params) => {
        const { viewId, handle } = params as { viewId: string; handle: string };
        await viewOf(viewId).executeCommand(handle);
        return null;
    });
    rpc.handleRequest("treeView.resolve", async (params, token) => {
        const { viewId, handle } = params as { viewId: string; handle: string };
        return await viewOf(viewId).resolveTreeItem(handle, token);
    });
    // Upstream throws for an unknown view here too; a notification has nobody to throw to.
    rpc.handleNotification("treeView.setVisible", (params) => {
        const { viewId, visible } = params as { viewId: string; visible: boolean };
        views.get(viewId)?.setVisible(visible);
    });
    rpc.handleNotification("treeView.setExpanded", (params) => {
        const { viewId, handle, expanded } = params as { viewId: string; handle: string; expanded: boolean };
        views.get(viewId)?.setExpanded(handle, expanded);
    });
    rpc.handleNotification("treeView.setSelection", (params) => {
        const { viewId, handles } = params as { viewId: string; handles: readonly string[] };
        views.get(viewId)?.setSelection(handles);
    });
    rpc.handleNotification("treeView.setCheckboxState", (params) => {
        const { viewId, items } = params as { viewId: string; items: readonly IWireTreeItemCheckboxUpdate[] };
        views
            .get(viewId)
            ?.setCheckboxState(items)
            .catch((err: unknown) => {
                console.error(`[tree view ${viewId}] Unable to change checkbox state: ${errorText(err)}`);
            });
    });

    function createTreeView<T>(viewId: string, viewOptions: vscode.TreeViewOptions<T>): vscode.TreeView<T> {
        // The extension's input is not trusted to match the types.
        const given: unknown = (viewOptions as Partial<vscode.TreeViewOptions<T>> | null | undefined)?.treeDataProvider;
        if (given === undefined || given === null) throw new Error("Options with treeDataProvider is mandatory");
        const view = new ExtHostTreeView<T>(viewId, viewOptions.treeDataProvider, rpc, options, options.owner?.current);
        views.set(viewId, view as ExtHostTreeView<unknown>);
        rpc.notify("treeView.register", {
            viewId,
            showCollapseAll: viewOptions.showCollapseAll === true,
            canSelectMany: viewOptions.canSelectMany === true,
            manageCheckboxStateManually: viewOptions.manageCheckboxStateManually === true,
            hasResolve: view.hasResolve,
            extensionId: options.owner?.current,
        });
        return view.createApi(() => {
            // A view replaced by a new registration under the same id leaves the new one alone.
            if (views.get(viewId) !== view) return;
            views.delete(viewId);
            rpc.notify("treeView.dispose", { viewId });
        });
    }

    /** Upstream `_convertArgument`: a row the view no longer has, or a view that is gone, is `undefined`. */
    const convertArgument = (arg: IWireTreeItemHandleArg): unknown =>
        views.get(arg.$treeViewId)?.getExtensionElement(arg.$treeItemHandle);

    return {
        processArgument: (arg) => {
            if (isTreeItemHandleArg(arg)) return convertArgument(arg);
            if (Array.isArray(arg)) {
                return arg.map((entry: unknown) => (isTreeItemHandleArg(entry) ? convertArgument(entry) : entry));
            }
            return arg;
        },
        registerTreeDataProvider: <T>(
            viewId: string,
            treeDataProvider: vscode.TreeDataProvider<T>,
        ): vscode.Disposable => {
            const treeView = createTreeView(viewId, { treeDataProvider });
            return new DisposableImpl(() => {
                treeView.dispose();
            });
        },
        createTreeView,
    };
}

class ExtHostTreeView<T> {
    public readonly hasResolve: boolean;
    private roots: ITreeNode<T>[] | undefined = undefined;
    private rootFetchToken: object | undefined = undefined;
    private readonly byHandle = new Map<string, ITreeNode<T>>();
    /** Upstream `_nodesToClear`: the rows of a root being refreshed, which the host still draws and runs. */
    private clearing = new Map<string, ITreeNode<T>>();
    private readonly byElement = new Map<T, ITreeNode<T>>();

    private visible = false;
    private selectedHandles: readonly string[] = [];
    private message = "";
    private title: string | undefined = undefined;
    private description: string | undefined = undefined;
    private badge: vscode.ViewBadge | undefined = undefined;

    private readonly onDidExpandElement = new EventEmitter<vscode.TreeViewExpansionEvent<T>>();
    private readonly onDidCollapseElement = new EventEmitter<vscode.TreeViewExpansionEvent<T>>();
    private readonly onDidChangeSelection = new EventEmitter<vscode.TreeViewSelectionChangeEvent<T>>();
    private readonly onDidChangeVisibility = new EventEmitter<vscode.TreeViewVisibilityChangeEvent>();
    private readonly onDidChangeCheckboxState = new EventEmitter<vscode.TreeCheckboxChangeEvent<T>>();

    /** Changes heard after the leading one in the current debounce window; `undefined` is the root. */
    private pending = new Set<T | undefined>();
    private debounceTimer: ReturnType<typeof setTimeout> | undefined = undefined;
    /** Settles when the refreshes sent so far are applied by the host: `reveal` waits for it. */
    private refreshQueue: Promise<void> = Promise.resolve();
    private readonly dataSubscription: vscode.Disposable | undefined;
    private disposed = false;

    public constructor(
        private readonly viewId: string,
        private readonly provider: vscode.TreeDataProvider<T>,
        private readonly rpc: SubprocessRpc,
        private readonly options: IExtHostTreeViewsOptions,
        /** The registering extension, named in upstream's error when `reveal` can't resolve an element. */
        private readonly extensionId: string | undefined,
    ) {
        this.hasResolve = typeof provider.resolveTreeItem === "function";
        this.dataSubscription = provider.onDidChangeTreeData?.((change) => {
            // Upstream ignores an empty array: nothing changed.
            if (Array.isArray(change) && change.length === 0) return;
            this.onDidChangeData(change as T | T[] | null | undefined);
        });
    }

    public createApi(unregister: () => void): vscode.TreeView<T> {
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- the API object has its own accessors and needs the view
        const view = this;
        return {
            onDidExpandElement: view.onDidExpandElement.event,
            onDidCollapseElement: view.onDidCollapseElement.event,
            get selection(): readonly T[] {
                return view.selectedElements();
            },
            onDidChangeSelection: view.onDidChangeSelection.event,
            get visible(): boolean {
                return view.visible;
            },
            onDidChangeVisibility: view.onDidChangeVisibility.event,
            onDidChangeCheckboxState: view.onDidChangeCheckboxState.event,
            get message(): string {
                return view.message;
            },
            set message(message: string | undefined) {
                view.message = messageText(message);
                view.rpc.notify("treeView.setMessage", { viewId: view.viewId, message: view.message });
            },
            get title(): string | undefined {
                return view.title;
            },
            set title(title: string | undefined) {
                view.title = title;
                view.notifyTitle();
            },
            get description(): string | undefined {
                return view.description;
            },
            set description(description: string | undefined) {
                view.description = description;
                view.notifyTitle();
            },
            get badge(): vscode.ViewBadge | undefined {
                return view.badge;
            },
            set badge(badge: vscode.ViewBadge | undefined) {
                view.setBadge(badge);
            },
            reveal: (element: T, revealOptions?: IRevealOptions): Thenable<void> => view.reveal(element, revealOptions),
            dispose: (): void => {
                unregister();
                view.dispose();
            },
        };
    }

    public async getChildren(parentHandle: string | undefined): Promise<IWireTreeItem[]> {
        if (parentHandle === undefined) return (this.roots ?? (await this.fetchChildren(undefined))).map(itemOf);
        const parent = this.byHandle.get(parentHandle);
        if (parent === undefined) {
            console.error(`[tree view ${this.viewId}] No tree item with id '${parentHandle}' found.`);
            return [];
        }
        return (parent.children ?? (await this.fetchChildren(parent))).map(itemOf);
    }

    public getExtensionElement(handle: string): T | undefined {
        return this.byHandle.get(handle)?.element;
    }

    public async executeCommand(handle: string): Promise<void> {
        const node = this.byHandle.get(handle) ?? this.clearing.get(handle);
        if (node === undefined) return;
        // The host has resolved the row before this, unless a change of the row came in between: it is asked again.
        const command = node.command ?? (await this.resolve(node, CancellationTokenNone)).command;
        if (command === undefined) return;
        await this.options.executeCommand(command.command, ...((command.arguments ?? []) as unknown[]));
    }

    public async resolveTreeItem(handle: string, token: ICancellationToken): Promise<IWireResolvedTreeItem> {
        const node = this.byHandle.get(handle);
        if (node === undefined) return {};
        const { tooltip, command } = await this.resolve(node, token);
        return { tooltip, command: toWireCommand(command) };
    }

    /**
     * Upstream `resolveTreeItem` with the "once per row" of `ResolvableTreeItem`: an answer to a cancelled request,
     * a failure and an answer for a row refreshed meanwhile are not remembered, the next request asks again.
     */
    private async resolve(node: ITreeNode<T>, token: ICancellationToken): Promise<IResolvedFields> {
        if (node.resolved !== undefined) return node.resolved;
        const { item, extensionItem } = node;
        const answer =
            (await callWithVscodeToken(token, (vscodeToken) =>
                this.provider.resolveTreeItem?.(extensionItem, node.element, vscodeToken),
            )) ?? extensionItem;
        validateTreeItem(this.viewId, answer);
        const resolved = { ...tooltipField(answer.tooltip), command: answer.command };
        if (!token.isCancellationRequested && node.item === item) node.resolved = resolved;
        return resolved;
    }

    public setVisible(visible: boolean): void {
        if (this.visible === visible) return;
        this.visible = visible;
        this.onDidChangeVisibility.fire(Object.freeze({ visible }));
    }

    public setExpanded(handle: string, expanded: boolean): void {
        const node = this.byHandle.get(handle);
        if (node === undefined) return;
        const emitter = expanded ? this.onDidExpandElement : this.onDidCollapseElement;
        emitter.fire(Object.freeze({ element: node.element }));
    }

    public setSelection(handles: readonly string[]): void {
        if (sameHandles(this.selectedHandles, handles)) return;
        this.selectedHandles = [...handles];
        this.onDidChangeSelection.fire(Object.freeze({ selection: this.selectedElements() }));
    }

    /** Upstream `setCheckboxState`: the item is asked again and gets the new state before the extension hears of it. */
    public async setCheckboxState(updates: readonly IWireTreeItemCheckboxUpdate[]): Promise<void> {
        const changes: Promise<[T, vscode.TreeItem, TreeItemCheckboxState]>[] = [];
        for (const { handle, checked } of updates) {
            const node = this.byHandle.get(handle);
            if (node === undefined) continue;
            // A cached row is answered to the host as it draws it now.
            node.item = { ...node.item, checked };
            changes.push(
                Promise.resolve(this.provider.getTreeItem(node.element)).then((treeItem) => [
                    node.element,
                    treeItem,
                    checked ? TreeItemCheckboxState.Checked : TreeItemCheckboxState.Unchecked,
                ]),
            );
        }
        const items = await Promise.all(changes);
        for (const [, treeItem, state] of items) treeItem.checkboxState = state;
        this.onDidChangeCheckboxState.fire({ items: items.map(([element, , state]) => [element, state]) });
    }

    private selectedElements(): T[] {
        const elements: T[] = [];
        for (const handle of this.selectedHandles) {
            const node = this.byHandle.get(handle);
            if (node !== undefined) elements.push(node.element);
        }
        return elements;
    }

    private notifyTitle(): void {
        this.rpc.notify("treeView.setTitle", { viewId: this.viewId, title: this.title, description: this.description });
    }

    /** As upstream: anything that is neither a badge nor `undefined` is ignored, the number is a whole positive one. */
    private setBadge(badge: vscode.ViewBadge | undefined): void {
        if (badge !== undefined && !isViewBadge(badge)) return;
        const previous = shownCount(this.badge);
        this.badge = badge && { value: Math.floor(Math.abs(badge.value)), tooltip: badge.tooltip };
        const value = shownCount(this.badge);
        if (value !== previous) this.rpc.notify("treeView.setBadge", { viewId: this.viewId, value });
    }

    private async reveal(element: T | undefined, revealOptions?: IRevealOptions): Promise<void> {
        const getParent = this.provider.getParent?.bind(this.provider);
        if (getParent === undefined) {
            throw new Error(
                "Required registered TreeDataProvider to implement 'getParent' method to access 'reveal' method",
            );
        }
        const select = revealOptions?.select ?? true;
        const focus = revealOptions?.focus ?? false;
        const expand = revealOptions?.expand ?? false;
        if (element === undefined || element === null) {
            await this.rpc.request("treeView.reveal", { viewId: this.viewId, parentChain: [], select, focus, expand });
            return;
        }
        let parentChain: ITreeNode<T>[];
        try {
            await this.refreshQueue;
            parentChain = await this.resolveParentChain(element, getParent);
        } catch (err: unknown) {
            // Upstream logs a parent chain it can't resolve and resolves the promise; the element itself
            // failing to resolve below rejects it.
            console.error(`[tree view ${this.viewId}] reveal failed: ${errorText(err)}`);
            return;
        }
        const node = await this.resolveTreeNode(element, parentChain.at(-1));
        const request: IWireTreeViewReveal = {
            viewId: this.viewId,
            item: node.item,
            parentChain: parentChain.map(itemOf),
            select,
            focus,
            expand,
        };
        await this.rpc.request("treeView.reveal", request);
    }

    /**
     * From the root down to the element's parent. As upstream `_resolveParent`, a shown element climbs its own rows
     * and only an unknown one asks the provider's `getParent`: Gradle for Java lists a fresh `Tasks` row on every
     * fetch that its `getParent` skips.
     */
    private async resolveParentChain(
        element: T,
        getParent: (element: T) => vscode.ProviderResult<T>,
    ): Promise<ITreeNode<T>[]> {
        const known = this.byElement.get(element);
        const parent = known === undefined ? await getParent(element) : known.parent?.element;
        if (parent === undefined || parent === null) return [];
        const chain = await this.resolveParentChain(parent, getParent);
        chain.push(await this.resolveTreeNode(parent, chain.at(-1)));
        return chain;
    }

    private async resolveTreeNode(element: T, parent: ITreeNode<T> | undefined): Promise<ITreeNode<T>> {
        const known = this.byElement.get(element);
        if (known !== undefined) return known;
        const extensionItem = await this.provider.getTreeItem(element);
        const handle = this.createHandle(element, extensionItem, parent);
        // Fetching the parent's children registers the element's node under the very same handle.
        await this.getChildren(parent?.item.handle);
        const node = this.byHandle.get(handle);
        if (node === undefined) {
            throw new Error(
                `Cannot resolve tree item for element ${handle} from extension ${String(this.extensionId)}`,
            );
        }
        return node;
    }

    /** The parent has no children cached: nothing under it is registered (a failed fetch forgets its rows too). */
    private async fetchChildren(parent: ITreeNode<T> | undefined): Promise<ITreeNode<T>[]> {
        const token = {};
        if (parent === undefined) this.rootFetchToken = token;
        else parent.fetchToken = token;
        const elements = ((await this.provider.getChildren(parent?.element)) ?? []).filter(
            (element): element is T => element !== undefined && element !== null,
        );
        const treeItems = await Promise.all(elements.map(async (element) => this.provider.getTreeItem(element)));
        // A refresh came in while the extension answered: its result is stale, the next request asks again.
        if (!this.isLatestFetch(parent, token)) return [];
        // Synchronous and one by one: a handle counts the siblings registered before it.
        const nodes: ITreeNode<T>[] = [];
        if (parent === undefined) this.roots = nodes;
        else parent.children = nodes;
        try {
            treeItems.forEach((item, index) => {
                nodes.push(this.registerNode(elements[index], item, parent));
            });
        } catch (err: unknown) {
            // Not cached half-built: the rows registered so far are forgotten, the next request asks the
            // extension again.
            this.clearChildren(parent);
            throw err;
        }
        return nodes;
    }

    /** A parent dropped by a refresh in the meantime is no longer in the tree: its fetch is stale too. */
    private isLatestFetch(parent: ITreeNode<T> | undefined, token: object): boolean {
        if (parent === undefined) return this.rootFetchToken === token;
        return parent.fetchToken === token && this.byHandle.get(parent.item.handle) === parent;
    }

    private registerNode(element: T, extensionItem: vscode.TreeItem, parent: ITreeNode<T> | undefined): ITreeNode<T> {
        validateTreeItem(this.viewId, extensionItem);
        const handle = this.createHandle(element, extensionItem, parent);
        const node: ITreeNode<T> = {
            item: toWireItem(handle, parent?.item.handle, extensionItem, this.hasResolve),
            element,
            extensionItem,
            command: extensionItem.command,
            resolved: undefined,
            parent,
            children: undefined,
            fetchToken: undefined,
        };
        // Upstream drops a stale element registered under the same `id` by another object.
        const previous = this.byHandle.get(handle);
        if (previous !== undefined) this.byElement.delete(previous.element);
        this.byHandle.set(handle, node);
        this.byElement.set(element, node);
        return node;
    }

    /**
     * Upstream `_createHandle`: `1/<id>`, or `<parent>/<n>:<label>` with the first free `n` among the siblings.
     * The element's own node is never registered at this point (a refreshed row is unregistered first), so
     * upstream's "its own handle counts as free" and the bound by the sibling count never apply.
     */
    private createHandle(
        element: T,
        { id, label, resourceUri }: vscode.TreeItem,
        parent: ITreeNode<T> | undefined,
    ): string {
        // Upstream tests truthiness: a number from plain JS counts too (Todo Tree's `1e6 * build + n`), `0` does not.
        if (id) return `${ID_HANDLE_PREFIX}/${id}`;
        const prefix = parent?.item.handle ?? LABEL_HANDLE_PREFIX;
        // Upstream escapes only the first slash.
        const elementId = (labelText(label) || (resourceUri === undefined ? "" : uriBasename(resourceUri))).replace(
            "/",
            "//",
        );
        for (let counter = 0; ; counter++) {
            const handle = `${prefix}/${counter}:${elementId}`;
            if (!this.byHandle.has(handle)) return handle;
        }
    }

    /** Forgets the subtree under the node (the whole tree for the root), as upstream `_addChildrenToClear`. */
    private clearChildren(parent: ITreeNode<T> | undefined): void {
        if (parent === undefined) {
            this.roots = undefined;
            this.rootFetchToken = undefined;
            this.byHandle.clear();
            this.byElement.clear();
            return;
        }
        if (parent.children === undefined) return;
        for (const child of parent.children) {
            this.clearChildren(child);
            this.byElement.delete(child.element);
            this.byHandle.delete(child.item.handle);
        }
        parent.children = undefined;
    }

    private onDidChangeData(change: T | T[] | null | undefined): void {
        const changed = Array.isArray(change) ? change : [change ?? undefined];
        if (this.debounceTimer === undefined) {
            // Leading edge: the first change of a quiet tree goes at once.
            this.queueRefresh(changed);
        } else {
            for (const element of changed) this.pending.add(element);
            clearTimeout(this.debounceTimer);
        }
        this.debounceTimer = setTimeout(() => {
            this.debounceTimer = undefined;
            const pending = this.pending;
            this.pending = new Set();
            // An empty set refreshes nothing.
            this.queueRefresh(pending);
        }, this.options.refreshDelayMs ?? TREE_REFRESH_DELAY_MS);
    }

    private queueRefresh(elements: Iterable<T | undefined>): void {
        const distinct = new Set(elements);
        this.refreshQueue = this.refreshQueue
            .then(() => this.refresh(distinct))
            .catch((err: unknown) => {
                console.error(`[tree view ${this.viewId}] Unable to refresh tree view: ${errorText(err)}`);
            });
    }

    private async refresh(elements: ReadonlySet<T | undefined>): Promise<void> {
        // A change queued just before `dispose()` is not sent.
        if (this.disposed) return;
        if (elements.has(undefined)) {
            this.clearing = new Map(this.byHandle);
            this.clearChildren(undefined);
            await this.rpc.request("treeView.refresh", { viewId: this.viewId });
            this.clearing = new Map();
            return;
        }
        const items: IWireTreeItem[] = [];
        for (const node of this.topLevelChanged(elements as ReadonlySet<T>)) {
            const previousHandle = node.item.handle;
            await this.refreshNode(node);
            items.push(node.item.handle === previousHandle ? node.item : { ...node.item, previousHandle });
        }
        if (items.length > 0) await this.rpc.request("treeView.refresh", { viewId: this.viewId, items });
    }

    /** Upstream `_getHandlesToRefresh`: unknown elements and those under another changed element drop out. */
    private topLevelChanged(elements: ReadonlySet<T>): ITreeNode<T>[] {
        const changed = new Set<ITreeNode<T>>();
        for (const element of elements) {
            const node = this.byElement.get(element);
            if (node !== undefined) changed.add(node);
        }
        return [...changed].filter((node) => {
            for (let parent = node.parent; parent !== undefined; parent = parent.parent) {
                if (changed.has(parent)) return false;
            }
            return true;
        });
    }

    /** The row is rebuilt in place: the same node, maybe under a new handle, without its children cache. */
    private async refreshNode(node: ITreeNode<T>): Promise<void> {
        const extensionItem = await this.provider.getTreeItem(node.element);
        validateTreeItem(this.viewId, extensionItem);
        this.clearChildren(node);
        this.byHandle.delete(node.item.handle);
        node.item = toWireItem(
            this.createHandle(node.element, extensionItem, node.parent),
            node.parent?.item.handle,
            extensionItem,
            this.hasResolve,
        );
        node.extensionItem = extensionItem;
        node.command = extensionItem.command;
        node.resolved = undefined;
        this.byHandle.set(node.item.handle, node);
    }

    /** The host no longer asks this view; dropping the provider's subscription is all that is left. */
    private dispose(): void {
        this.disposed = true;
        this.dataSubscription?.dispose();
    }
}

/** Upstream `isTreeViewConvertableItem`, without `$focusedTreeItem` (`view/title` gets no row). */
function isTreeItemHandleArg(arg: unknown): arg is IWireTreeItemHandleArg {
    // `null` and `undefined` read as an empty object; a primitive has no such fields either.
    const { $treeViewId, $treeItemHandle } = (arg ?? {}) as Partial<Record<keyof IWireTreeItemHandleArg, unknown>>;
    return typeof $treeViewId === "string" && typeof $treeItemHandle === "string";
}

function itemOf<T>(node: ITreeNode<T>): IWireTreeItem {
    return node.item;
}

function validateTreeItem(viewId: string, extensionItem: vscode.TreeItem): void {
    const value: unknown = extensionItem;
    if (typeof value !== "object" || value === null) {
        throw new Error(`Tree view ${viewId} has provided an invalid tree item.`);
    }
}

function toWireItem(
    handle: string,
    parentHandle: string | undefined,
    item: vscode.TreeItem,
    hasResolve: boolean,
): IWireTreeItem {
    const label = labelText(item.label);
    return {
        handle,
        parentHandle,
        label: label || (item.resourceUri === undefined ? "" : uriBasename(item.resourceUri)),
        // Upstream drops a label without text as a whole: its ranges are not the resource name's.
        labelHighlights: label === "" ? undefined : labelHighlights(item.label),
        description: typeof item.description === "string" || item.description === true ? item.description : undefined,
        collapsibleState: collapsibleStateOf(item.collapsibleState),
        themeIcon:
            item.iconPath instanceof ThemeIcon ? { id: item.iconPath.id, color: item.iconPath.color?.id } : undefined,
        resourceUri: item.resourceUri?.toString(),
        // A row that can be resolved asks for its tooltip first, whatever its label is.
        ...tooltipField(item.tooltip ?? (hasResolve ? undefined : markdownLabel(item))),
        contextValue: typeof item.contextValue === "string" ? item.contextValue : undefined,
        checked: checkedOf(item.checkboxState),
        command: toWireCommand(item.command),
    };
}

function toWireCommand(command: vscode.Command | undefined): IWireTreeItem["command"] {
    return command && { id: command.command, title: String(command.title as unknown) };
}

/** Upstream `_getCheckbox`; `tooltip` and `accessibilityInformation` have nowhere to show. */
function checkedOf(checkbox: vscode.TreeItem["checkboxState"] | null): boolean | undefined {
    if (checkbox === undefined || checkbox === null) return undefined;
    const state = typeof checkbox === "object" ? checkbox.state : checkbox;
    return (state as number) === (TreeItemCheckboxState.Checked as number);
}

function collapsibleStateOf(state: vscode.TreeItemCollapsibleState | undefined): WireTreeItemCollapsibleState {
    // The d.ts enum and ours are distinct types with the same values.
    const value = state as number | undefined;
    if (value === (TreeItemCollapsibleState.Collapsed as number)) return 1;
    if (value === (TreeItemCollapsibleState.Expanded as number)) return 2;
    return 0;
}

/** Upstream `toTreeItemLabel`, the text. */
function labelText(label: string | vscode.TreeItemLabel | undefined): string {
    const raw: unknown = label;
    if (typeof raw === "string") return raw;
    if (typeof raw !== "object" || raw === null) return "";
    const value: unknown = (raw as { label?: unknown }).label;
    if (typeof value === "string") return value;
    return value instanceof MarkdownString ? value.value : "";
}

/** Upstream `getHover`: without a tooltip a markdown label is the hover, unless the row has a resource to show. */
function markdownLabel(item: vscode.TreeItem): unknown {
    const label: unknown = (item.label as { label?: unknown } | undefined)?.label;
    return item.resourceUri === undefined && label instanceof MarkdownString ? label : undefined;
}

/** Upstream `toTreeItemLabel`, the ranges: only pairs of numbers, none is `undefined`. */
function labelHighlights(label: string | vscode.TreeItemLabel | undefined): WireLabelHighlight[] | undefined {
    const raw: unknown = (label as { highlights?: unknown }).highlights;
    if (!Array.isArray(raw)) return undefined;
    const pairs = raw.filter(isNumberPair);
    return pairs.length === 0 ? undefined : pairs;
}

function uriBasename(uri: vscode.Uri): string {
    return uri.path.slice(uri.path.lastIndexOf("/") + 1);
}

/** Upstream `ViewBadge.isViewBadge`; the extension's input is not trusted to match the types. */
function isViewBadge(badge: unknown): boolean {
    const { value, tooltip } = (badge ?? {}) as Partial<Record<keyof vscode.ViewBadge, unknown>>;
    return typeof value === "number" && !Number.isNaN(value) && (!tooltip || typeof tooltip === "string");
}

/** 0 — nothing to show. An infinite number is none too: upstream's reaches the renderer as `null`. */
function shownCount(badge: vscode.ViewBadge | undefined): number {
    return badge !== undefined && Number.isFinite(badge.value) ? badge.value : 0;
}

/** A `MarkdownString` (proposed upstream) is shown as its source text: there is no markdown renderer for a line. */
function messageText(message: unknown): string {
    if (typeof message === "string") return message;
    return message instanceof MarkdownString ? message.value : "";
}

function sameHandles(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((handle, index) => handle === b[index]);
}

function errorText(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}
