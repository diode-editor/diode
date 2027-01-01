import { describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { flushMicrotasks } from "../../../../TestUtils/timing.ts";
import { CancellationTokenSource, type ICancellationToken } from "../../../base/common/cancellation.ts";

import { createExtHostTreeViews } from "./extHostTreeViews.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import type { IWireTreeItem } from "./treeViewWireTypes.ts";
import { EventEmitter, MarkdownString, TreeItem } from "./vscodeTypes.ts";

type Resolve = NonNullable<vscode.TreeDataProvider<vscode.TreeItem>["resolveTreeItem"]>;

/** A flat tree whose elements are its items; every `getTreeItem` builds the item anew with `build`. */
function setup(resolveTreeItem: Resolve | undefined, build: (item: vscode.TreeItem) => void = () => undefined) {
    const stub = makeStubRpc();
    const executed: unknown[][] = [];
    const changed = new EventEmitter<vscode.TreeItem | undefined>();
    const element = new TreeItem("row");
    const items: vscode.TreeItem[] = [];
    const members = createExtHostTreeViews(stub.rpc, {
        executeCommand: (id, ...args) => {
            executed.push([id, ...args]);
            return Promise.resolve();
        },
    });
    members.createTreeView<vscode.TreeItem>("v", {
        treeDataProvider: {
            onDidChangeTreeData: changed.event,
            getChildren: () => [element],
            getTreeItem: () => {
                const item = new TreeItem("row");
                build(item);
                items.push(item);
                return item;
            },
            resolveTreeItem,
        },
    });
    const call = (method: string, token?: ICancellationToken, handle = "0/0:row"): Promise<unknown> =>
        stub.callRequest(method, { viewId: "v", handle }, token);
    return {
        stub,
        executed,
        changed,
        element,
        items,
        children: () => stub.callRequest("treeView.getChildren", { viewId: "v" }) as Promise<IWireTreeItem[]>,
        resolve: (token?: ICancellationToken, handle?: string) => call("treeView.resolve", token, handle),
        open: () => call("treeView.executeCommand"),
    };
}

describe("extHostTreeViews — resolveTreeItem", () => {
    it("[api:TreeDataProvider.resolveTreeItem] the host learns at registration that the provider has it", () => {
        const { stub } = setup((item) => item);
        expect(stub.notifies[0]).toMatchObject({ method: "treeView.register", params: { hasResolve: true } });
    });

    it("[api:TreeDataProvider.resolveTreeItem] gets the very item of getTreeItem and its element; asked once", async () => {
        const calls: unknown[][] = [];
        const s = setup((item, element) => {
            calls.push([item, element]);
            item.tooltip = new MarkdownString("**resolved**");
            item.command = { command: "demo.hello", title: "Hello", arguments: [1, "b"] };
            // Upstream: nothing returned is the item itself.
            return undefined;
        });
        const [row] = await s.children();
        expect(row.tooltip).toBeUndefined();
        expect(row.command).toBeUndefined();
        expect(calls).toEqual([]);

        const answer = { tooltip: { value: "**resolved**" }, command: { id: "demo.hello", title: "Hello" } };
        expect(await s.resolve()).toMatchObject(answer);
        expect(await s.resolve()).toMatchObject(answer);
        await s.open();

        expect(s.executed).toEqual([["demo.hello", 1, "b"]]);
        expect(calls).toHaveLength(1);
        expect(calls[0][0]).toBe(s.items[0]);
        expect(calls[0][1]).toBe(s.element);
    });

    it("[api:TreeDataProvider.resolveTreeItem] another item returned is the answer, an empty one too; a change of the row asks again", async () => {
        const answer = new TreeItem("other");
        const s = setup(() => Promise.resolve(answer));
        await s.children();
        expect(await s.resolve()).toEqual({});
        await s.open();
        expect(s.executed).toEqual([]);

        answer.tooltip = "tip";
        answer.command = { command: "demo.other", title: "" };
        s.changed.fire(s.element);
        await flushMicrotasks(20);
        expect(await s.resolve()).toEqual({ tooltip: "tip", command: { id: "demo.other", title: "" } });
        await s.open();
        expect(s.executed).toEqual([["demo.other"]]);
    });

    it("[api:TreeDataProvider.resolveTreeItem] the command of getTreeItem wins over one written into the same item", async () => {
        const s = setup(
            (item) => {
                item.command = { command: "demo.late", title: "" };
                return item;
            },
            (item) => {
                item.command = { command: "demo.own", title: "" };
            },
        );
        await s.children();
        await s.resolve();
        await s.open();
        s.changed.fire(s.element);
        await flushMicrotasks(20);
        await s.resolve();
        await s.open();
        expect(s.executed).toEqual([["demo.own"], ["demo.own"]]);
    });

    it("[api:TreeDataProvider.resolveTreeItem] an answer that a change of the row overtook is not remembered: the open asks again", async () => {
        const answers: ((item: vscode.TreeItem) => void)[] = [];
        const s = setup(() => new Promise((resolve) => answers.push(resolve)));
        await s.children();
        const answer = (command: string): vscode.TreeItem => {
            const item = new TreeItem("row");
            item.command = { command, title: "" };
            return item;
        };
        const resolved = s.resolve();
        s.changed.fire(s.element);
        await flushMicrotasks(20);
        answers[0](answer("demo.stale"));
        expect(await resolved).toEqual({ command: { id: "demo.stale", title: "" } });

        const opened = s.open();
        await flushMicrotasks(20);
        answers[1](answer("demo.fresh"));
        await opened;
        expect(s.executed).toEqual([["demo.fresh"]]);
    });

    it("[api:TreeDataProvider.resolveTreeItem] the cancellation reaches the provider, its answer is not remembered", async () => {
        let cancelled = 0;
        const resolve = vi.fn<Resolve>((item, _element, token) => {
            token.onCancellationRequested(() => cancelled++);
            return Promise.resolve(item);
        });
        const s = setup(resolve);
        await s.children();
        const source = new CancellationTokenSource();
        const resolved = s.resolve(source.token);
        source.cancel();
        await resolved;
        expect(cancelled).toBe(1);

        await s.resolve();
        await s.resolve();
        expect(resolve).toHaveBeenCalledTimes(2);
    });

    it.each<[string, Resolve, string]>([
        [
            "throws",
            () => {
                throw new Error("boom");
            },
            "boom",
        ],
        ["rejects", () => Promise.reject(new Error("late boom")), "late boom"],
        ["answers garbage", () => 5 as never, "Tree view v has provided an invalid tree item."],
    ])(
        "[api:TreeDataProvider.resolveTreeItem] a provider that %s rejects the request and is asked again",
        async (_name, failing, message) => {
            const resolve = vi.fn<Resolve>(failing);
            const s = setup(resolve);
            await s.children();
            await expect(s.resolve()).rejects.toThrow(message);
            await expect(s.resolve()).rejects.toThrow(message);
            expect(resolve).toHaveBeenCalledTimes(2);
            expect(await s.children()).toHaveLength(1);
        },
    );

    it("a markdown label is the tooltip only in a view without resolveTreeItem", async () => {
        const label = (item: vscode.TreeItem): void => {
            item.label = { label: new MarkdownString("*md*") } as never;
        };
        expect((await setup(undefined, label).children())[0].tooltip).toMatchObject({ value: "*md*" });
        expect((await setup((item) => item, label).children())[0].tooltip).toBeUndefined();
    });

    it("a row that is gone resolves to nothing", async () => {
        const s = setup((item) => item);
        await s.children();
        expect(await s.resolve(undefined, "0/0:gone")).toEqual({});
    });
});
