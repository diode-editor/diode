import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { createExtHostTreeViews, type ITreeViewMembers, TREE_REFRESH_DELAY_MS } from "./extHostTreeViews.ts";
import { type IStubRpc, makeStubRpc } from "./testStubRpc.ts";
import type { IWireTreeItem, IWireTreeViewReveal } from "./treeViewWireTypes.ts";
import { ExtensionOwner } from "./vscodeHostContext.ts";
import {
    EventEmitter,
    MarkdownString,
    ThemeColor,
    ThemeIcon,
    TreeItem,
    TreeItemCheckboxState,
    TreeItemCollapsibleState,
    Uri,
} from "./vscodeTypes.ts";

interface INode {
    readonly item: vscode.TreeItem;
    children?: INode[];
    parent?: INode;
}

function node(item: vscode.TreeItem | string, children?: INode[]): INode {
    const treeItem =
        typeof item === "string"
            ? new TreeItem(
                  item,
                  children === undefined ? TreeItemCollapsibleState.None : TreeItemCollapsibleState.Collapsed,
              )
            : item;
    const created: INode = { item: treeItem, children };
    for (const child of children ?? []) child.parent = created;
    return created;
}

function labelOf(element: INode): string {
    return typeof element.item.label === "string" ? element.item.label : "";
}

function provider(
    roots: () => INode[],
    withParent = false,
): vscode.TreeDataProvider<INode> & {
    readonly changed: EventEmitter<INode | INode[] | undefined | null>;
} {
    const changed = new EventEmitter<INode | INode[] | undefined | null>();
    return {
        changed,
        onDidChangeTreeData: changed.event,
        getTreeItem: (element) => element.item,
        getChildren: (element) => (element === undefined ? roots() : (element.children ?? [])),
        ...(withParent ? { getParent: (element: INode) => element.parent } : {}),
    };
}

interface ISetup {
    readonly stub: IStubRpc;
    readonly members: ITreeViewMembers;
    readonly executed: unknown[][];
    children(parentHandle?: string, viewId?: string): Promise<IWireTreeItem[]>;
}

function setup(owner?: ExtensionOwner): ISetup {
    const stub = makeStubRpc();
    const executed: unknown[][] = [];
    const members = createExtHostTreeViews(stub.rpc, {
        executeCommand: (id, ...args) => {
            executed.push([id, ...args]);
            return Promise.resolve();
        },
        ...(owner === undefined ? {} : { owner }),
    });
    return {
        stub,
        members,
        executed,
        children: (parentHandle, viewId = "v") =>
            stub.callRequest("treeView.getChildren", {
                viewId,
                ...(parentHandle === undefined ? {} : { parentHandle }),
            }) as Promise<IWireTreeItem[]>,
    };
}

function notifications(stub: IStubRpc, method: string): unknown[] {
    return stub.notifies.filter((n) => n.method === method).map((n) => n.params);
}

function requests(stub: IStubRpc, method: string): unknown[] {
    return stub.requests.filter((r) => r.method === method).map((r) => r.params);
}

describe("extHostTreeViews — registration", () => {
    it("createTreeView without a provider throws upstream's message", () => {
        const { members } = setup();
        expect(() => members.createTreeView("v", undefined as unknown as vscode.TreeViewOptions<unknown>)).toThrow(
            "Options with treeDataProvider is mandatory",
        );
        expect(() => members.createTreeView("v", {} as vscode.TreeViewOptions<unknown>)).toThrow(
            "Options with treeDataProvider is mandatory",
        );
        expect(() =>
            members.createTreeView("v", { treeDataProvider: null } as unknown as vscode.TreeViewOptions<unknown>),
        ).toThrow("Options with treeDataProvider is mandatory");
    });

    it("[api:TreeViewOptions.manageCheckboxStateManually] tells the host the view, its options and the owner", () => {
        const owner = new ExtensionOwner();
        const { members, stub } = setup(owner);
        owner.runAs("pub.ext", () =>
            members.createTreeView("v", {
                treeDataProvider: provider(() => []),
                showCollapseAll: true,
                canSelectMany: true,
                manageCheckboxStateManually: true,
            }),
        );
        members.registerTreeDataProvider(
            "w",
            provider(() => []),
        );
        expect(notifications(stub, "treeView.register")).toEqual([
            {
                viewId: "v",
                showCollapseAll: true,
                canSelectMany: true,
                manageCheckboxStateManually: true,
                hasResolve: false,
                extensionId: "pub.ext",
            },
            {
                viewId: "w",
                showCollapseAll: false,
                canSelectMany: false,
                manageCheckboxStateManually: false,
                hasResolve: false,
            },
        ]);
    });

    it("registerTreeDataProvider's dispose frees the view", async () => {
        const { members, stub, children } = setup();
        const disposable = members.registerTreeDataProvider(
            "v",
            provider(() => [node("a")]),
        );
        disposable.dispose();
        expect(notifications(stub, "treeView.dispose")).toEqual([{ viewId: "v" }]);
        await expect(children()).rejects.toThrow("No tree view with id 'v' registered.");
    });

    it("a repeated registration answers from the new provider; the old dispose leaves it alone", async () => {
        const { members, stub, children } = setup();
        const first = members.createTreeView("v", { treeDataProvider: provider(() => [node("old")]) });
        members.createTreeView("v", { treeDataProvider: provider(() => [node("new")]) });
        first.dispose();
        expect(notifications(stub, "treeView.dispose")).toEqual([]);
        expect((await children()).map((item) => item.label)).toEqual(["new"]);
    });

    it("requests for an unknown view reject; notifications for it are ignored", async () => {
        const { stub } = setup();
        await expect(stub.callRequest("treeView.executeCommand", { viewId: "x", handle: "h" })).rejects.toThrow(
            "No tree view with id 'x' registered.",
        );
        expect(() => {
            stub.fire("treeView.setVisible", { viewId: "x", visible: true });
            stub.fire("treeView.setExpanded", { viewId: "x", handle: "h", expanded: true });
            stub.fire("treeView.setSelection", { viewId: "x", handles: [] });
        }).not.toThrow();
    });
});

describe("extHostTreeViews — rows", () => {
    it("serializes a TreeItem as upstream: label, description, state, ThemeIcon, resource, context, command", async () => {
        const { members, children } = setup();
        const full = new TreeItem("full", TreeItemCollapsibleState.Expanded);
        full.description = "desc";
        full.iconPath = new ThemeIcon("package", new ThemeColor("charts.red"));
        full.resourceUri = Uri.file("/w/a.ts");
        full.contextValue = "ctx";
        full.command = { command: "x.run", title: "Run", arguments: [1] };
        const bare = new TreeItem("bare");
        bare.description = false;
        bare.iconPath = Uri.file("/icons/a.svg");
        bare.collapsibleState = undefined;
        bare.contextValue = 5 as unknown as string;
        const pathOnly = new TreeItem("path");
        pathOnly.description = true;
        pathOnly.iconPath = new ThemeIcon("play");
        members.createTreeView("v", { treeDataProvider: provider(() => [node(full), node(bare), node(pathOnly)]) });
        expect(await children()).toEqual([
            {
                handle: "0/0:full",
                label: "full",
                description: "desc",
                collapsibleState: 2,
                themeIcon: { id: "package", color: "charts.red" },
                resourceUri: "file:///w/a.ts",
                contextValue: "ctx",
                command: { id: "x.run", title: "Run" },
            },
            { handle: "0/0:bare", label: "bare", collapsibleState: 0 },
            { handle: "0/0:path", label: "path", description: true, collapsibleState: 0, themeIcon: { id: "play" } },
        ]);
    });

    it("the label is a TreeItemLabel's text, a MarkdownString's source, or the resource's name", async () => {
        const { members, children } = setup();
        const labelled = new TreeItem({ label: "from label", highlights: [[0, 4]] });
        const markdown = new TreeItem({ label: new MarkdownString("**md**") as unknown as string });
        const odd = new TreeItem({ label: 42 as unknown as string });
        const resource = new TreeItem(Uri.file("/w/dir/file.txt"));
        const nothing = new TreeItem("");
        const weird = new TreeItem(null as unknown as string);
        members.createTreeView("v", {
            treeDataProvider: provider(() =>
                [labelled, markdown, odd, resource, nothing, weird].map((item) => node(item)),
            ),
        });
        expect((await children()).map((item) => [item.handle, item.label])).toEqual([
            ["0/0:from label", "from label"],
            ["0/0:**md**", "**md**"],
            ["0/0:", ""],
            ["0/0:file.txt", "file.txt"],
            ["0/1:", ""],
            ["0/2:", ""],
        ]);
    });

    it("[api:TreeItemLabel.highlights] sends the label's number pairs, nothing when there are none", async () => {
        const { members, children } = setup();
        const labelled = (label: string, highlights: unknown): TreeItem =>
            new TreeItem({ label, highlights: highlights as [number, number][] });
        const garbage = [[1], [1, 2, 3], ["1", 2], [1, "2"], null, 4];
        const noText = labelled("", [[0, 1]]);
        noText.resourceUri = Uri.file("/w/file.txt");
        const items = [
            labelled("match", [[0, 2], ...garbage, [-3, -1]]),
            labelled("garbage", garbage),
            labelled("empty", []),
            labelled("odd", "0,1"),
            new TreeItem({ label: "plain" }),
            new TreeItem("string"),
            noText,
        ];
        members.createTreeView("v", { treeDataProvider: provider(() => items.map((item) => node(item))) });
        expect((await children()).map((item) => [item.label, item.labelHighlights])).toEqual([
            [
                "match",
                [
                    [0, 2],
                    [-3, -1],
                ],
            ],
            ["garbage", undefined],
            ["empty", undefined],
            ["odd", undefined],
            ["plain", undefined],
            ["string", undefined],
            ["file.txt", undefined],
        ]);
    });

    it("[api:TreeItem.tooltip] sends the tooltip; without one, a markdown label of a row with no resource", async () => {
        const { members, children } = setup();
        const row = (label: string | MarkdownString, fields: Partial<TreeItem> = {}): INode =>
            node(Object.assign(new TreeItem({ label: label as string }), fields));
        const markdown = new MarkdownString("**tip** $(check)", true);
        markdown.isTrusted = true;
        const resourceUri = Uri.file("/w/file.txt");
        members.createTreeView("v", {
            treeDataProvider: provider(() => [
                row("string", { tooltip: "tip" }),
                row("empty", { tooltip: "" }),
                row("markdown", { tooltip: markdown }),
                row("none"),
                row(new MarkdownString("**md**")),
                row(new MarkdownString("**md own**"), { tooltip: "own" }),
                row(new MarkdownString("**md file**"), { resourceUri }),
                node(new TreeItem("plain string")),
                node(new TreeItem(resourceUri)),
            ]),
        });
        expect((await children()).map((item) => [item.label, item.tooltip])).toEqual([
            ["string", "tip"],
            ["empty", ""],
            ["markdown", { value: "**tip** $(check)", isTrusted: true, supportThemeIcons: true }],
            ["none", undefined],
            ["**md**", expect.objectContaining({ value: "**md**" })],
            ["**md own**", "own"],
            ["**md file**", undefined],
            ["plain string", undefined],
            ["file.txt", undefined],
        ]);
    });

    it("an invalid child under a parent is retried on the next request", async () => {
        const { members, children } = setup();
        let invalid = true;
        const parent = node("p", [node("c")]);
        members.createTreeView("v", {
            treeDataProvider: {
                getTreeItem: (element: INode) =>
                    element === parent || !invalid ? element.item : (null as unknown as TreeItem),
                getChildren: (element?: INode) => (element === undefined ? [parent] : (element.children ?? [])),
            },
        });
        await children();
        await expect(children("0/0:p")).rejects.toThrow("invalid tree item");
        invalid = false;
        expect((await children("0/0:p")).map((item) => item.label)).toEqual(["c"]);
    });

    it("rows registered before an invalid sibling are forgotten: the retry gets the same handles", async () => {
        const { members, children } = setup();
        let invalid = true;
        const parent = node("p", []);
        const bad = node("bad");
        members.createTreeView("v", {
            treeDataProvider: {
                getTreeItem: (element: INode) =>
                    element === bad && invalid ? (null as unknown as TreeItem) : element.item,
                // Fresh objects on every call, as a provider that builds its rows on request.
                getChildren: (element?: INode) => (element === undefined ? [parent] : [node("a"), bad]),
            },
        });
        await children();
        await expect(children("0/0:p")).rejects.toThrow("invalid tree item");
        invalid = false;
        expect((await children("0/0:p")).map((item) => item.handle)).toEqual(["0/0:p/0:a", "0/0:p/0:bad"]);
    });

    it("three same-named children under a single root get three counters", async () => {
        const { members, children } = setup();
        members.createTreeView("v", {
            treeDataProvider: provider(() => [node("p", [node("c"), node("c"), node("c")])]),
        });
        await children();
        expect((await children("0/0:p")).map((item) => item.handle)).toEqual(["0/0:p/0:c", "0/0:p/1:c", "0/0:p/2:c"]);
    });

    it("handles are `1/<id>`, or the label with a counter among same-named siblings, under the parent's handle", async () => {
        const { members, children } = setup();
        const withId = new TreeItem("x");
        withId.id = "stable";
        const emptyId = new TreeItem("y");
        emptyId.id = "";
        const parent = node("a/b", [node("c"), node("c")]);
        members.createTreeView("v", { treeDataProvider: provider(() => [node(withId), node(emptyId), parent]) });
        expect((await children()).map((item) => item.handle)).toEqual(["1/stable", "0/0:y", "0/0:a//b"]);
        expect((await children("0/0:a//b")).map((item) => [item.handle, item.parentHandle])).toEqual([
            ["0/0:a//b/0:c", "0/0:a//b"],
            ["0/0:a//b/1:c", "0/0:a//b"],
        ]);
    });

    it("a numeric id from plain JS is `1/<id>` too, as upstream's truthiness test; `0` is no id", async () => {
        const { members, children } = setup();
        const numbered = (label: string, id: number): INode => {
            const item = new TreeItem(label);
            (item as { id: unknown }).id = id;
            return node(item);
        };
        members.createTreeView("v", { treeDataProvider: provider(() => [numbered("x", 0), numbered("y", 1000001)]) });
        expect((await children()).map((item) => item.handle)).toEqual(["0/0:x", "1/1000001"]);
    });

    it("a second element under the same id replaces the first", async () => {
        const { members, stub, children, executed } = setup();
        const first = new TreeItem("first");
        first.id = "same";
        first.command = { command: "x.first", title: "First" };
        const second = new TreeItem("second");
        second.id = "same";
        second.command = { command: "x.second", title: "Second" };
        const firstNode = node(first);
        const p = provider(() => [firstNode, node(second)]);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        await stub.callRequest("treeView.executeCommand", { viewId: "v", handle: "1/same" });
        expect(executed).toEqual([["x.second"]]);
        p.changed.fire(firstNode);
        for (let i = 0; i < 10; i++) await Promise.resolve();
        expect(requests(stub, "treeView.refresh")).toEqual([]);
    });

    it("a tree item that is not an object is invalid", async () => {
        const { members, children } = setup();
        members.createTreeView("v", {
            treeDataProvider: {
                getTreeItem: () => 42 as unknown as TreeItem,
                getChildren: () => ["a"],
            },
        });
        await expect(children()).rejects.toThrow("Tree view v has provided an invalid tree item.");
    });

    it("children come from the cache until a refresh clears it", async () => {
        let calls = 0;
        const { members, children } = setup();
        const p = provider(() => {
            calls++;
            return [node("a")];
        });
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        await children();
        expect(calls).toBe(1);
    });

    it("an unknown parent handle is an empty answer", async () => {
        const { members, children } = setup();
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        members.createTreeView("v", { treeDataProvider: provider(() => [node("a")]) });
        expect(await children("nope")).toEqual([]);
        expect(error).toHaveBeenCalledWith("[tree view v] No tree item with id 'nope' found.");
        error.mockRestore();
    });

    it("null and undefined children are dropped; a null answer is no children", async () => {
        const { members, children } = setup();
        members.createTreeView("v", {
            treeDataProvider: {
                getTreeItem: (element: string) => new TreeItem(element),
                getChildren: (element?: string) =>
                    element === undefined ? (["a", null, undefined, "b"] as unknown as string[]) : null,
            },
        });
        expect((await children()).map((item) => item.label)).toEqual(["a", "b"]);
        expect(await children("0/0:a")).toEqual([]);
    });

    it("getChildren and getTreeItem failures reject the request; an invalid item does too", async () => {
        const { members, children } = setup();
        let mode: "throw" | "item" | "invalid" = "throw";
        members.createTreeView("v", {
            treeDataProvider: {
                getTreeItem: (element: string) => {
                    if (mode === "item") throw new Error("item failed");
                    return (mode === "invalid" ? null : new TreeItem(element))!;
                },
                getChildren: () => {
                    if (mode === "throw") throw new Error("children failed");
                    return ["a"];
                },
            },
        });
        await expect(children()).rejects.toThrow("children failed");
        mode = "item";
        await expect(children()).rejects.toThrow("item failed");
        mode = "invalid";
        await expect(children()).rejects.toThrow("Tree view v has provided an invalid tree item.");
        mode = "ok" as typeof mode;
        expect((await children()).map((item) => item.label)).toEqual(["a"]);
    });

    it("executeCommand runs the row's command with its own arguments; a row without one does nothing", async () => {
        const { members, children, stub, executed } = setup();
        const target = { kind: "target" };
        const runnable = new TreeItem("run");
        runnable.command = { command: "x.run", title: "Run", arguments: [target, 2] };
        const noArgs = new TreeItem("noargs");
        noArgs.command = { command: "x.plain", title: "Plain" };
        members.createTreeView("v", { treeDataProvider: provider(() => [node(runnable), node(noArgs), node("idle")]) });
        await children();
        await stub.callRequest("treeView.executeCommand", { viewId: "v", handle: "0/0:run" });
        await stub.callRequest("treeView.executeCommand", { viewId: "v", handle: "0/0:noargs" });
        await stub.callRequest("treeView.executeCommand", { viewId: "v", handle: "0/0:idle" });
        await stub.callRequest("treeView.executeCommand", { viewId: "v", handle: "0/0:gone" });
        expect(executed).toEqual([["x.run", target, 2], ["x.plain"]]);
        expect(executed[0][1]).toBe(target);
    });

    it("a row clicked while the root refreshes still runs its command; after the refresh only the new rows do", async () => {
        const { members, children, stub, executed } = setup();
        const row = (label: string): INode => {
            const item = new TreeItem(label);
            item.command = { command: `x.${label}`, title: label };
            return node(item);
        };
        let roots = [row("old")];
        const p = provider(() => roots);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        // Upstream `_nodesToClear`: the host draws the old rows until its `$refresh` is answered.
        let answer: () => void = () => undefined;
        stub.responder = (method) =>
            method === "treeView.refresh" ? new Promise<void>((resolve) => (answer = resolve)) : undefined;
        roots = [row("new")];
        p.changed.fire(undefined);
        for (let i = 0; i < 10; i++) await Promise.resolve();
        expect(requests(stub, "treeView.refresh")).toEqual([{ viewId: "v" }]);
        await stub.callRequest("treeView.executeCommand", { viewId: "v", handle: "0/0:old" });
        expect(executed).toEqual([["x.old"]]);
        answer();
        await children();
        await stub.callRequest("treeView.executeCommand", { viewId: "v", handle: "0/0:old" });
        await stub.callRequest("treeView.executeCommand", { viewId: "v", handle: "0/0:new" });
        expect(executed).toEqual([["x.old"], ["x.new"]]);
    });
});

describe("extHostTreeViews — processArgument (view/item/context arguments)", () => {
    it("a row's handle becomes the very element the provider returned, an array of them each element", async () => {
        const { members, children } = setup();
        const a = node("a", [node("a1")]);
        const b = node("b");
        members.createTreeView("v", { treeDataProvider: provider(() => [a, b]) });
        await children();
        await children("0/0:a");
        const handleOf = (handle: string) => ({ $treeViewId: "v", $treeItemHandle: handle });
        expect(members.processArgument(handleOf("0/0:a"))).toBe(a);
        expect(members.processArgument(handleOf("0/0:a/0:a1"))).toBe(a.children?.[0]);
        const selection = members.processArgument([handleOf("0/0:a"), handleOf("0/0:b"), 7]) as unknown[];
        expect(selection).toEqual([a, b, 7]);
        expect(selection[1]).toBe(b);
    });

    it("an unknown row or view is undefined; anything that is not a handle passes through as is", async () => {
        const { members, children } = setup();
        members.createTreeView("v", { treeDataProvider: provider(() => [node("a")]) });
        await children();
        expect(members.processArgument({ $treeViewId: "v", $treeItemHandle: "0/0:gone" })).toBeUndefined();
        expect(members.processArgument({ $treeViewId: "other", $treeItemHandle: "0/0:a" })).toBeUndefined();
        const plain = { $treeViewId: "v" };
        expect(members.processArgument(plain)).toBe(plain);
        const numericHandle = { $treeViewId: "v", $treeItemHandle: 1 };
        expect(members.processArgument(numericHandle)).toBe(numericHandle);
        const numericView = { $treeViewId: 1, $treeItemHandle: "0/0:a" };
        expect(members.processArgument(numericView)).toBe(numericView);
        expect(members.processArgument(null)).toBeNull();
        expect(members.processArgument(undefined)).toBeUndefined();
        expect(members.processArgument("0/0:a")).toBe("0/0:a");
        expect(members.processArgument([])).toEqual([]);
    });

    it("a row refreshed with a new element under the same id resolves to the new element", async () => {
        const { members, children, stub } = setup();
        const first = new TreeItem("first");
        first.id = "same";
        let roots = [node(first)];
        const data = provider(() => roots);
        members.createTreeView("v", { treeDataProvider: data });
        await children();
        const second = new TreeItem("second");
        second.id = "same";
        roots = [node(second)];
        data.changed.fire(undefined);
        await vi.waitFor(() => {
            expect(requests(stub, "treeView.refresh")).toHaveLength(1);
        });
        await children();
        expect(members.processArgument({ $treeViewId: "v", $treeItemHandle: "1/same" })).toBe(roots[0]);
    });
});

describe("extHostTreeViews — TreeView state", () => {
    it("visible, expansion and selection follow the host, each change once", async () => {
        const { members, children, stub } = setup();
        const a = node("a", [node("a1")]);
        const b = node("b");
        const view = members.createTreeView("v", { treeDataProvider: provider(() => [a, b]) });
        const events: string[] = [];
        view.onDidChangeVisibility((e) => events.push(`visible:${e.visible}`));
        view.onDidExpandElement((e) => events.push(`expand:${labelOf(e.element)}`));
        view.onDidCollapseElement((e) => events.push(`collapse:${labelOf(e.element)}`));
        view.onDidChangeSelection((e) => events.push(`selection:${e.selection.map(labelOf).join(",")}`));
        await children();
        expect(view.visible).toBe(false);
        expect(view.selection).toEqual([]);
        // Nothing selected yet: an empty selection is no change.
        stub.fire("treeView.setSelection", { viewId: "v", handles: [] });
        stub.fire("treeView.setVisible", { viewId: "v", visible: true });
        stub.fire("treeView.setVisible", { viewId: "v", visible: true });
        stub.fire("treeView.setExpanded", { viewId: "v", handle: "0/0:a", expanded: true });
        stub.fire("treeView.setExpanded", { viewId: "v", handle: "0/0:a", expanded: false });
        stub.fire("treeView.setExpanded", { viewId: "v", handle: "nope", expanded: true });
        stub.fire("treeView.setSelection", { viewId: "v", handles: ["0/0:a", "0/0:b", "gone"] });
        stub.fire("treeView.setSelection", { viewId: "v", handles: ["0/0:a", "0/0:b", "gone"] });
        stub.fire("treeView.setSelection", { viewId: "v", handles: ["0/0:b", "0/0:a", "gone"] });
        stub.fire("treeView.setSelection", { viewId: "v", handles: ["0/0:b"] });
        expect(view.visible).toBe(true);
        expect(view.selection).toEqual([b]);
        expect(events).toEqual([
            "visible:true",
            "expand:a",
            "collapse:a",
            "selection:a,b",
            "selection:b,a",
            "selection:b",
        ]);
    });

    it("title, description and message go to the host", () => {
        const { members, stub } = setup();
        const view = members.createTreeView("v", { treeDataProvider: provider(() => []) });
        expect(view.title).toBeUndefined();
        expect(view.message).toBe("");
        view.title = "Title";
        expect(view.title).toBe("Title");
        view.description = "desc";
        view.title = undefined;
        view.message = "hello";
        view.message = new MarkdownString("**md**") as unknown as string;
        view.message = undefined;
        expect(view.description).toBe("desc");
        expect(view.message).toBe("");
        expect(notifications(stub, "treeView.setTitle")).toEqual([
            { viewId: "v", title: "Title" },
            { viewId: "v", title: "Title", description: "desc" },
            { viewId: "v", description: "desc" },
        ]);
        expect(notifications(stub, "treeView.setMessage")).toEqual([
            { viewId: "v", message: "hello" },
            { viewId: "v", message: "**md**" },
            { viewId: "v", message: "" },
        ]);
    });

    it("[api:TreeView.badge] a new number goes to the host, the same one does not; undefined is 0", () => {
        const { members, stub } = setup();
        const view = members.createTreeView("v", { treeDataProvider: provider(() => []) });
        const sent = () =>
            notifications(stub, "treeView.setBadge").map((params) => (params as { value: number }).value);
        expect(view.badge).toBeUndefined();
        view.badge = undefined;
        view.badge = { value: 0, tooltip: "" };
        expect(sent()).toEqual([]);

        view.badge = { value: 3, tooltip: "3 items" };
        view.badge = { value: 3, tooltip: "three" };
        expect(view.badge).toEqual({ value: 3, tooltip: "three" });
        expect(notifications(stub, "treeView.setBadge")).toEqual([{ viewId: "v", value: 3 }]);

        view.badge = { value: 4, tooltip: "" };
        view.badge = undefined;
        expect(view.badge).toBeUndefined();
        expect(sent()).toEqual([3, 4, 0]);
    });

    it("[api:ViewBadge.value] a negative or fractional number is made whole; what is no badge is ignored, as upstream", () => {
        const { members, stub } = setup();
        const view = members.createTreeView("v", { treeDataProvider: provider(() => []) });
        view.badge = { value: -2.5, tooltip: "t" };
        expect(view.badge).toEqual({ value: 2, tooltip: "t" });
        for (const junk of [null, 5, {}, { value: "7", tooltip: "" }, { value: NaN }, { value: 7, tooltip: 1 }]) {
            view.badge = junk as never;
        }
        expect(view.badge).toEqual({ value: 2, tooltip: "t" });
        view.badge = { value: 7 } as never;
        expect(notifications(stub, "treeView.setBadge")).toEqual([
            { viewId: "v", value: 2 },
            { viewId: "v", value: 7 },
        ]);
    });

    it("dispose silences the events and further changes", async () => {
        const { members, stub, children } = setup();
        const p = provider(() => [node("a")]);
        const view = members.createTreeView("v", { treeDataProvider: p });
        await children();
        const events: string[] = [];
        view.onDidChangeVisibility(() => events.push("visible"));
        view.dispose();
        view.dispose();
        p.changed.fire(undefined);
        await Promise.resolve();
        expect(events).toEqual([]);
        expect(requests(stub, "treeView.refresh")).toEqual([]);
        expect(notifications(stub, "treeView.dispose")).toEqual([{ viewId: "v" }]);
    });
});

describe("extHostTreeViews — checkboxes", () => {
    function checkbox(label: string, state: vscode.TreeItem["checkboxState"] | null): INode {
        const created = node(label);
        created.item.checkboxState = state as vscode.TreeItem["checkboxState"];
        return created;
    }

    it("[api:TreeItem.checkboxState] a number or an object reaches the host as the state; none is no checkbox", async () => {
        const { members, children } = setup();
        const roots = [
            checkbox("a", TreeItemCheckboxState.Checked),
            checkbox("b", TreeItemCheckboxState.Unchecked),
            checkbox("c", {
                state: TreeItemCheckboxState.Checked,
                tooltip: "t",
                accessibilityInformation: { label: "l" },
            }),
            checkbox("d", { state: TreeItemCheckboxState.Unchecked }),
            checkbox("e", null),
            node("f"),
        ];
        members.createTreeView("v", { treeDataProvider: provider(() => roots) });
        expect((await children()).map((row) => row.checked)).toEqual([true, false, true, false, undefined, undefined]);
    });

    it("[api:TreeView.onDidChangeCheckboxState] [api:TreeItemCheckboxState] hands over the elements with their new states", async () => {
        const { members, stub, children } = setup();
        const a = checkbox("a", { state: TreeItemCheckboxState.Unchecked, tooltip: "t" });
        const b = checkbox("b", TreeItemCheckboxState.Checked);
        const view = members.createTreeView("v", { treeDataProvider: provider(() => [a, b]) });
        const events: (readonly [INode, vscode.TreeItemCheckboxState])[][] = [];
        const seen: unknown[] = [];
        view.onDidChangeCheckboxState((e) => {
            events.push([...e.items]);
            seen.push(a.item.checkboxState, b.item.checkboxState);
        });
        await children();
        stub.fire("treeView.setCheckboxState", {
            viewId: "v",
            items: [
                { handle: "0/0:a", checked: true },
                { handle: "gone", checked: true },
                { handle: "0/0:b", checked: false },
            ],
        });
        stub.fire("treeView.setCheckboxState", { viewId: "none", items: [] });
        await vi.waitFor(() => {
            expect(events).toEqual([
                [
                    [a, TreeItemCheckboxState.Checked],
                    [b, TreeItemCheckboxState.Unchecked],
                ],
            ]);
        });
        expect(events[0][0][0]).toBe(a);
        expect(seen).toEqual([TreeItemCheckboxState.Checked, TreeItemCheckboxState.Unchecked]);
        // The cached rows answer with it, though the provider was not asked for them again.
        expect((await children()).map((row) => row.checked)).toEqual([true, false]);
    });

    it("a getTreeItem that fails on the change is logged, and the extension hears nothing", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { members, stub, children } = setup();
        const p = provider(() => [checkbox("a", TreeItemCheckboxState.Unchecked)]);
        const view = members.createTreeView("v", { treeDataProvider: p });
        const heard = vi.fn();
        view.onDidChangeCheckboxState(heard);
        await children();
        p.getTreeItem = () => Promise.reject(new Error("boom"));
        stub.fire("treeView.setCheckboxState", { viewId: "v", items: [{ handle: "0/0:a", checked: true }] });
        await vi.waitFor(() => {
            expect(error).toHaveBeenCalledWith("[tree view v] Unable to change checkbox state: boom");
        });
        expect(heard).not.toHaveBeenCalled();
        error.mockRestore();
    });
});

describe("extHostTreeViews — refresh", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    async function drain(): Promise<void> {
        for (let i = 0; i < 10; i++) await Promise.resolve();
    }

    it("fire() clears the cache and rereads the root; the first change goes at once", async () => {
        let roots = [node("a")];
        const { members, stub, children } = setup();
        const p = provider(() => roots);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        roots = [node("b")];
        p.changed.fire(undefined);
        await drain();
        expect(requests(stub, "treeView.refresh")).toEqual([{ viewId: "v" }]);
        expect((await children()).map((item) => item.label)).toEqual(["b"]);
    });

    it("fire(null) is the root too; fire([]) is nothing", async () => {
        const { members, stub, children } = setup();
        const p = provider(() => [node("a")]);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        p.changed.fire([]);
        await drain();
        expect(requests(stub, "treeView.refresh")).toEqual([]);
        p.changed.fire(null);
        await drain();
        expect(requests(stub, "treeView.refresh")).toEqual([{ viewId: "v" }]);
    });

    it("a burst becomes one request now and one after the window", async () => {
        const { members, stub, children } = setup();
        const p = provider(() => [node("a")]);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        for (let i = 0; i < 5; i++) p.changed.fire(undefined);
        await drain();
        expect(requests(stub, "treeView.refresh")).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(TREE_REFRESH_DELAY_MS - 1);
        expect(requests(stub, "treeView.refresh")).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(1);
        await drain();
        expect(requests(stub, "treeView.refresh")).toHaveLength(2);
        // A quiet window sends nothing more.
        await vi.advanceTimersByTimeAsync(TREE_REFRESH_DELAY_MS * 3);
        expect(requests(stub, "treeView.refresh")).toHaveLength(2);
    });

    it("each change restarts the window: a change inside it is sent a full window after the last one", async () => {
        const { members, stub, children } = setup();
        const a = node("a");
        const p = provider(() => [a]);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        p.changed.fire(undefined);
        await drain();
        await children();
        await vi.advanceTimersByTimeAsync(TREE_REFRESH_DELAY_MS / 2);
        p.changed.fire(a);
        await vi.advanceTimersByTimeAsync(TREE_REFRESH_DELAY_MS * 0.75);
        await drain();
        expect(requests(stub, "treeView.refresh")).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(TREE_REFRESH_DELAY_MS / 2);
        await drain();
        expect(requests(stub, "treeView.refresh")).toHaveLength(2);
    });

    it("a root refresh forgets every row: a change of an old one before the reread is nothing", async () => {
        const { members, stub, children } = setup();
        const a = node("a");
        const p = provider(() => [a]);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        p.changed.fire(undefined);
        await drain();
        p.changed.fire(a);
        await vi.advanceTimersByTimeAsync(TREE_REFRESH_DELAY_MS);
        await drain();
        expect(requests(stub, "treeView.refresh")).toEqual([{ viewId: "v" }]);
    });

    it("a row refresh forgets the whole subtree: a grandchild and the child's handle are gone", async () => {
        const { members, stub, children, executed } = setup();
        const grandchild = node("g");
        const child = node("c", [grandchild]);
        child.item.command = { command: "x.child", title: "Child" };
        const parent = node("p", [child]);
        const p = provider(() => [parent]);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        await children("0/0:p");
        await children("0/0:p/0:c");
        p.changed.fire(parent);
        await drain();
        await stub.callRequest("treeView.executeCommand", { viewId: "v", handle: "0/0:p/0:c" });
        expect(executed).toEqual([]);
        await vi.advanceTimersByTimeAsync(TREE_REFRESH_DELAY_MS);
        p.changed.fire(grandchild);
        await vi.advanceTimersByTimeAsync(TREE_REFRESH_DELAY_MS);
        await drain();
        expect(requests(stub, "treeView.refresh")).toHaveLength(1);
    });

    it("a row refreshed into an invalid tree item is logged as upstream's error", async () => {
        const { members, children } = setup();
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const a = node("a");
        let invalid = false;
        const p = provider(() => [a]);
        members.createTreeView("v", {
            treeDataProvider: {
                ...p,
                getTreeItem: (element: INode) => (invalid ? (null as unknown as TreeItem) : element.item),
            },
        });
        await children();
        invalid = true;
        p.changed.fire(a);
        await drain();
        expect(error).toHaveBeenCalledWith(
            "[tree view v] Unable to refresh tree view: Tree view v has provided an invalid tree item.",
        );
        error.mockRestore();
    });

    it("a single change in a quiet tree is one request, nothing trails it", async () => {
        const { members, stub, children } = setup();
        const p = provider(() => [node("a")]);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        p.changed.fire(undefined);
        await vi.advanceTimersByTimeAsync(TREE_REFRESH_DELAY_MS * 2);
        expect(requests(stub, "treeView.refresh")).toHaveLength(1);
    });

    it("the window is the option's when given", async () => {
        const stub = makeStubRpc();
        const members = createExtHostTreeViews(stub.rpc, {
            executeCommand: () => Promise.resolve(),
            refreshDelayMs: 10,
        });
        const p = provider(() => [node("a")]);
        members.createTreeView("v", { treeDataProvider: p });
        await stub.callRequest("treeView.getChildren", { viewId: "v" });
        p.changed.fire(undefined);
        p.changed.fire(undefined);
        await vi.advanceTimersByTimeAsync(10);
        await drain();
        expect(requests(stub, "treeView.refresh")).toHaveLength(2);
    });

    it("fire(el) sends the changed row and forgets its subtree; unknown and nested ones drop out", async () => {
        const { members, stub, children } = setup();
        const child = node("child", [node("grandchild")]);
        const parent = node("parent", [child]);
        const other = node("other");
        const p = provider(() => [parent, other]);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        await children("0/0:parent");
        await children("0/0:parent/0:child");
        parent.item.description = "changed";
        p.changed.fire([child, parent, node("stranger"), parent]);
        await drain();
        expect(requests(stub, "treeView.refresh")).toEqual([
            {
                viewId: "v",
                items: [{ handle: "0/0:parent", label: "parent", description: "changed", collapsibleState: 1 }],
            },
        ]);
        // The subtree is read again from the provider.
        child.children = [node("fresh")];
        expect(await children("0/0:parent")).toHaveLength(1);
        expect((await children("0/0:parent/0:child")).map((item) => item.label)).toEqual(["fresh"]);
    });

    it("fire(el) of a nested row alone refreshes just it", async () => {
        const { members, stub, children } = setup();
        const child = node("child");
        const parent = node("parent", [child]);
        const p = provider(() => [parent]);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        await children("0/0:parent");
        p.changed.fire(child);
        await drain();
        expect(requests(stub, "treeView.refresh")).toEqual([
            {
                viewId: "v",
                items: [
                    { handle: "0/0:parent/0:child", parentHandle: "0/0:parent", label: "child", collapsibleState: 0 },
                ],
            },
        ]);
    });

    it("an element that is not shown is not refreshed", async () => {
        const { members, stub } = setup();
        const p = provider(() => [node("a")]);
        members.createTreeView("v", { treeDataProvider: p });
        p.changed.fire(node("a"));
        await drain();
        expect(requests(stub, "treeView.refresh")).toEqual([]);
    });

    it("a rename moves the row to its new handle", async () => {
        const { members, stub, children, executed } = setup();
        const element = node("before");
        element.item.command = { command: "x.run", title: "Run" };
        const p = provider(() => [element]);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        element.item.label = "after";
        p.changed.fire(element);
        await drain();
        expect(requests(stub, "treeView.refresh")).toEqual([
            {
                viewId: "v",
                items: [
                    {
                        handle: "0/0:after",
                        previousHandle: "0/0:before",
                        label: "after",
                        collapsibleState: 0,
                        command: { id: "x.run", title: "Run" },
                    },
                ],
            },
        ]);
        await stub.callRequest("treeView.executeCommand", { viewId: "v", handle: "0/0:before" });
        await stub.callRequest("treeView.executeCommand", { viewId: "v", handle: "0/0:after" });
        expect(executed).toEqual([["x.run"]]);
    });

    it("a failed refresh is logged and doesn't block the next one", async () => {
        const { members, stub, children } = setup();
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        let fail = true;
        stub.responder = (method) => {
            if (method === "treeView.refresh" && fail) throw new Error("host gone");
            return null;
        };
        const p = provider(() => [node("a")]);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        p.changed.fire(undefined);
        await drain();
        expect(error).toHaveBeenCalledWith("[tree view v] Unable to refresh tree view: host gone");
        fail = false;
        await vi.advanceTimersByTimeAsync(TREE_REFRESH_DELAY_MS);
        p.changed.fire(undefined);
        await drain();
        expect(requests(stub, "treeView.refresh")).toHaveLength(2);
        error.mockRestore();
    });

    it("a non-Error failure is logged as text", async () => {
        const { members, stub, children } = setup();
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        stub.responder = (method) => {
            // eslint-disable-next-line @typescript-eslint/only-throw-error -- the wire may reject with anything
            if (method === "treeView.refresh") throw "closed";
            return null;
        };
        const p = provider(() => [node("a")]);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        p.changed.fire(undefined);
        await drain();
        expect(error).toHaveBeenCalledWith("[tree view v] Unable to refresh tree view: closed");
        error.mockRestore();
    });

    it("a fetch overtaken by a refresh doesn't register its stale rows", async () => {
        const { members, stub } = setup();
        let release: (nodes: INode[]) => void = () => undefined;
        let calls = 0;
        const p = provider(() => []);
        members.createTreeView("v", {
            treeDataProvider: {
                ...p,
                getChildren: () => {
                    calls++;
                    if (calls === 1) {
                        return new Promise<INode[]>((resolve) => {
                            release = resolve;
                        });
                    }
                    return [node("fresh")];
                },
            },
        });
        const stale = stub.callRequest("treeView.getChildren", { viewId: "v" }) as Promise<IWireTreeItem[]>;
        p.changed.fire(undefined);
        await drain();
        release([node("stale")]);
        expect(await stale).toEqual([]);
        const fresh = (await stub.callRequest("treeView.getChildren", { viewId: "v" })) as IWireTreeItem[];
        expect(fresh.map((item) => item.label)).toEqual(["fresh"]);
    });

    it("a change queued right before dispose is not sent", async () => {
        const { members, stub, children } = setup();
        const p = provider(() => [node("a")]);
        const view = members.createTreeView("v", { treeDataProvider: p });
        await children();
        p.changed.fire(undefined);
        view.dispose();
        await drain();
        expect(requests(stub, "treeView.refresh")).toEqual([]);
    });

    it("a child fetch overtaken by a root refresh registers nothing; the next request asks again", async () => {
        const { members, stub, children } = setup();
        let release: (nodes: INode[]) => void = () => undefined;
        let slow = true;
        const parent = node("p", [node("c")]);
        const p = provider(() => [parent]);
        members.createTreeView("v", {
            treeDataProvider: {
                ...p,
                getChildren: (element?: INode) => {
                    if (element === undefined) return [parent];
                    if (!slow) return element.children;
                    return new Promise<INode[]>((resolve) => {
                        release = resolve;
                    });
                },
            },
        });
        await children();
        const stale = children("0/0:p");
        p.changed.fire(undefined);
        await drain();
        release([node("stale")]);
        expect(await stale).toEqual([]);
        await expect(children("0/0:p")).resolves.toEqual([]);
        slow = false;
        await children();
        expect((await children("0/0:p")).map((item) => item.label)).toEqual(["c"]);
    });

    it("the same parent asked twice at once: only the latest answer registers its rows", async () => {
        const { members, children } = setup();
        const releases: (() => void)[] = [];
        const parent = node("p", []);
        members.createTreeView("v", {
            treeDataProvider: {
                getTreeItem: (element: INode) => element.item,
                getChildren: (element?: INode) =>
                    element === undefined
                        ? [parent]
                        : new Promise<INode[]>((resolve) => {
                              releases.push(() => {
                                  resolve([node("a")]);
                              });
                          }),
            },
        });
        await children();
        const first = children("0/0:p");
        const second = children("0/0:p");
        await drain();
        for (const release of releases) release();
        expect(await first).toEqual([]);
        expect((await second).map((item) => item.handle)).toEqual(["0/0:p/0:a"]);
    });

    it("two children fetched at once both answer", async () => {
        const { members, children } = setup();
        const releases: (() => void)[] = [];
        const a = node("a", [node("a1")]);
        const b = node("b", [node("b1")]);
        members.createTreeView("v", {
            treeDataProvider: {
                getTreeItem: (element: INode) => element.item,
                getChildren: (element?: INode) =>
                    element === undefined
                        ? [a, b]
                        : new Promise<INode[]>((resolve) => {
                              releases.push(() => {
                                  resolve(element.children ?? []);
                              });
                          }),
            },
        });
        await children();
        const first = children("0/0:a");
        const second = children("0/0:b");
        await drain();
        for (const release of releases) release();
        expect((await first).map((item) => item.label)).toEqual(["a1"]);
        expect((await second).map((item) => item.label)).toEqual(["b1"]);
    });

    it("a child dropped by its parent's refresh is no longer refreshed", async () => {
        const { members, stub, children } = setup();
        const child = node("child");
        const parent = node("parent", [child]);
        const p = provider(() => [parent]);
        members.createTreeView("v", { treeDataProvider: p });
        await children();
        await children("0/0:parent");
        parent.children = [node("other")];
        p.changed.fire(parent);
        await drain();
        await vi.advanceTimersByTimeAsync(TREE_REFRESH_DELAY_MS);
        p.changed.fire(child);
        await drain();
        expect(requests(stub, "treeView.refresh")).toHaveLength(1);
    });

    it("dispose drops the provider's subscription; a provider without the event disposes too", () => {
        const { members } = setup();
        const subscriptions: string[] = [];
        const view = members.createTreeView("v", {
            treeDataProvider: {
                onDidChangeTreeData: () => {
                    subscriptions.push("subscribed");
                    return { dispose: () => subscriptions.push("disposed") };
                },
                getTreeItem: (element: INode) => element.item,
                getChildren: () => [],
            },
        });
        view.dispose();
        expect(subscriptions).toEqual(["subscribed", "disposed"]);
        const quiet = members.createTreeView("w", {
            treeDataProvider: { getTreeItem: (element: INode) => element.item, getChildren: () => [] },
        });
        expect(() => {
            quiet.dispose();
        }).not.toThrow();
    });
});

describe("extHostTreeViews — reveal", () => {
    it("rejects without getParent, as upstream", async () => {
        const { members } = setup();
        const view = members.createTreeView("v", { treeDataProvider: provider(() => [node("a")]) });
        await expect(view.reveal(node("a"))).rejects.toThrow(
            "Required registered TreeDataProvider to implement 'getParent' method to access 'reveal' method",
        );
    });

    it("resolves the parent chain through getParent and sends rows the host can key", async () => {
        const { members, stub } = setup();
        const leaf = node("leaf");
        const mid = node("mid", [leaf]);
        const top = node("top", [mid]);
        const view = members.createTreeView("v", { treeDataProvider: provider(() => [top], true) });
        await view.reveal(leaf, { select: false, focus: true, expand: 2 });
        expect(requests(stub, "treeView.reveal")).toEqual([
            {
                viewId: "v",
                item: {
                    handle: "0/0:top/0:mid/0:leaf",
                    parentHandle: "0/0:top/0:mid",
                    label: "leaf",
                    collapsibleState: 0,
                },
                parentChain: [
                    { handle: "0/0:top", label: "top", collapsibleState: 1 },
                    { handle: "0/0:top/0:mid", parentHandle: "0/0:top", label: "mid", collapsibleState: 1 },
                ],
                select: false,
                focus: true,
                expand: 2,
            },
        ]);
    });

    it("defaults are select, no focus, no expand; a known element reuses its node", async () => {
        const { members, stub, children } = setup();
        const top = node("top");
        const view = members.createTreeView("v", { treeDataProvider: provider(() => [top], true) });
        await children();
        await view.reveal(top);
        expect(requests(stub, "treeView.reveal")).toEqual([
            {
                viewId: "v",
                item: { handle: "0/0:top", label: "top", collapsibleState: 0 },
                parentChain: [],
                select: true,
                focus: false,
                expand: false,
            },
        ]);
    });

    it("a getParent that answers null for a root ends the chain there", async () => {
        const { members, stub } = setup();
        const leaf = node("leaf");
        const top = node("top", [leaf]);
        const view = members.createTreeView("v", {
            treeDataProvider: { ...provider(() => [top]), getParent: (element: INode) => element.parent ?? null },
        });
        await view.reveal(leaf);
        const [request] = requests(stub, "treeView.reveal") as IWireTreeViewReveal[];
        expect(request.parentChain.map((item) => item.label)).toEqual(["top"]);
    });

    it("[api:TreeView.reveal] a shown element climbs its own rows, not getParent (Gradle for Java's task row)", async () => {
        // Gradle's provider lists a fresh `Tasks` row between a project and its groups on every fetch, while
        // getParent skips it and ends at the workspace folder the single-root tree never shows.
        const { members, stub, children } = setup();
        const task = node("build");
        const group = node("build", [task]);
        const project = node("demo");
        node("workspace", [project]);
        const view = members.createTreeView("v", {
            treeDataProvider: {
                getTreeItem: (element: INode) => element.item,
                getChildren: (element?: INode) => {
                    if (element === undefined) return [project];
                    if (element === project) return [node("Tasks", [group])];
                    return element.children ?? [];
                },
                getParent: (element: INode) => (element === group ? project : element.parent),
            },
        });
        const [demo] = await children();
        const [tasks] = await children(demo.handle);
        const [buildGroup] = await children(tasks.handle);
        await children(buildGroup.handle);
        await view.reveal(task, { focus: true, expand: true });
        const [request] = requests(stub, "treeView.reveal") as IWireTreeViewReveal[];
        expect(request.parentChain.map((item) => item.handle)).toEqual([
            "0/0:demo",
            "0/0:demo/0:Tasks",
            "0/0:demo/0:Tasks/0:build",
        ]);
        expect(request.item?.handle).toBe("0/0:demo/0:Tasks/0:build/0:build");
    });

    it("a null element is the view only, too", async () => {
        const { members, stub } = setup();
        const view = members.createTreeView("v", { treeDataProvider: provider(() => [], true) });
        await view.reveal(null as unknown as INode);
        expect(requests(stub, "treeView.reveal")).toEqual([
            { viewId: "v", parentChain: [], select: true, focus: false, expand: false },
        ]);
    });

    it("a chain three levels deep keeps every ancestor in order", async () => {
        const { members, stub } = setup();
        const leaf = node("leaf");
        const c = node("c", [leaf]);
        const b = node("b", [c]);
        const a = node("a", [b]);
        const view = members.createTreeView("v", { treeDataProvider: provider(() => [a], true) });
        await view.reveal(leaf);
        const [request] = requests(stub, "treeView.reveal") as IWireTreeViewReveal[];
        expect(request.parentChain.map((item) => item.label)).toEqual(["a", "b", "c"]);
        expect(request.item?.handle).toBe("0/0:a/0:b/0:c/0:leaf");
    });

    it("without an element only the view is revealed", async () => {
        const { members, stub } = setup();
        const view = members.createTreeView("v", { treeDataProvider: provider(() => [], true) });
        await view.reveal(undefined as unknown as INode, { focus: true });
        expect(requests(stub, "treeView.reveal")).toEqual([
            { viewId: "v", parentChain: [], select: true, focus: true, expand: false },
        ]);
    });

    it("[api:TreeView.reveal] an element the provider doesn't list rejects with upstream's message", async () => {
        const owner = new ExtensionOwner();
        const { members, stub } = setup(owner);
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const view = owner.runAs("pub.ext", () =>
            members.createTreeView("v", { treeDataProvider: provider(() => [node("a")], true) }),
        );
        await expect(view.reveal(node("ghost"))).rejects.toThrow(
            new Error("Cannot resolve tree item for element 0/0:ghost from extension pub.ext"),
        );
        expect(requests(stub, "treeView.reveal")).toEqual([]);
        expect(error).not.toHaveBeenCalled();
        error.mockRestore();
    });

    it("a parent the provider doesn't list is logged and resolves without a request", async () => {
        const { members, stub } = setup();
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const view = members.createTreeView("v", { treeDataProvider: provider(() => [node("a")], true) });
        const leaf = node("leaf");
        node("ghost", [leaf]);
        await view.reveal(leaf);
        expect(requests(stub, "treeView.reveal")).toEqual([]);
        expect(error).toHaveBeenCalledWith(
            "[tree view v] reveal failed: Cannot resolve tree item for element 0/0:ghost from extension undefined",
        );
        error.mockRestore();
    });

    it("[api:TreeView.reveal] of two reveals racing on the root fetch, the stale one rejects", async () => {
        const { members, stub } = setup();
        const leaf = node(Object.assign(new TreeItem("duplicate"), { id: "dup" }));
        const pending: ((nodes: INode[]) => void)[] = [];
        const view = members.createTreeView("v", {
            treeDataProvider: {
                ...provider(() => [], true),
                getChildren: () =>
                    new Promise<INode[]>((resolve) => {
                        pending.push(resolve);
                    }),
            },
        });
        const settled = [view.reveal(leaf), view.reveal(leaf)].map(async (reveal) =>
            reveal.then(
                () => undefined,
                (err: unknown) => err,
            ),
        );
        await vi.waitFor(() => {
            expect(pending).toHaveLength(2);
        });
        pending[0]([leaf]);
        // As upstream: the stale fetch settles before the latest one answers.
        await new Promise((resolve) => setTimeout(resolve, 0));
        pending[1]([leaf]);
        const [first, second] = await Promise.all(settled);
        expect(first).toEqual(new Error("Cannot resolve tree item for element 1/dup from extension undefined"));
        expect(second).toBeUndefined();
        expect(requests(stub, "treeView.reveal")).toHaveLength(1);
    });

    it("a failing getParent is logged as text", async () => {
        const { members } = setup();
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const view = members.createTreeView("v", {
            treeDataProvider: {
                ...provider(() => []),
                getParent: () => {
                    // eslint-disable-next-line @typescript-eslint/only-throw-error -- an extension may throw anything
                    throw "parent lost";
                },
            },
        });
        await view.reveal(node("x"));
        expect(error).toHaveBeenCalledWith("[tree view v] reveal failed: parent lost");
        error.mockRestore();
    });
});
