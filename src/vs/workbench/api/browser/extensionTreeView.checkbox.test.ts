import { Size } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it } from "vitest";

import { TestApp } from "../../../../TestUtils/TestApp.ts";
import { flushMicrotasks } from "../../../../TestUtils/timing.ts";
import { Event } from "../../../base/common/event.ts";
import { NERD_FONT_ICONS } from "../../../platform/theme/common/productIconService.ts";
import type { IExtensionTreeDataSource } from "../common/iExtensionTreeViewsSink.ts";
import type { IWireTreeItem } from "../common/treeViewWireTypes.ts";

import { ExtensionTreeView, type IExtensionTreeViewOptions } from "./extensionTreeView.ts";

/** Rows by parent handle, `""` is the root. A row's handle is its label. */
type Rows = Record<string, IWireTreeItem[]>;

function row(label: string, checked?: boolean, extra: Partial<IWireTreeItem> = {}): IWireTreeItem {
    return { handle: label, label, checked, collapsibleState: 0, ...extra };
}

/** Expanded on first show, unless `collapsibleState` says otherwise. */
function parentRow(label: string, checked?: boolean, extra: Partial<IWireTreeItem> = {}): IWireTreeItem {
    return row(label, checked, { collapsibleState: 2, ...extra });
}

async function setup(rows: Rows, options: Partial<IExtensionTreeViewOptions> = {}) {
    for (const [parentHandle, children] of Object.entries(rows)) {
        if (parentHandle !== "") rows[parentHandle] = children.map((child) => ({ ...child, parentHandle }));
    }
    /** What the extension hears: one string per event. */
    const events: string[] = [];
    const executed: string[] = [];
    const selections: (readonly string[])[] = [];
    const source: IExtensionTreeDataSource = {
        getChildren: (handle) => Promise.resolve(rows[handle ?? ""] ?? []),
        executeCommand: (handle) => {
            executed.push(handle);
            return Promise.resolve();
        },
        setVisible: () => undefined,
        setExpanded: () => undefined,
        setSelection: (handles) => {
            selections.push(handles);
        },
        setCheckboxState: (items) => {
            events.push(items.map(({ handle, checked }) => `${handle}: ${checked ? "1" : "0"}`).join(", "));
        },
    };
    const tree = new ExtensionTreeView(
        "test.view",
        source,
        { canSelectMany: false, manageCheckboxStateManually: false, ...options },
        {
            openOnSingleClick: () => true,
            expandOnRowClick: () => true,
            renderIndentGuides: () => "none",
            onDidChangeRenderIndentGuides: Event.None,
            notifyError: () => undefined,
            hasColor: () => false,
            relativeDirectory: () => "",
            icons: NERD_FONT_ICONS,
            itemMenu: () => [],
            onDidChangeItemMenu: Event.None,
            showContextMenu: () => undefined,
            executeCommand: () => undefined,
            decoration: () => undefined,
            onDidChangeDecorations: Event.None,
        },
    );
    const app = TestApp.createWithContent(tree.view, new Size(40, 12));
    const settle = () => flushMicrotasks(20);
    /** The frame without the indent and the chevron. */
    const lines = (): string[] => {
        app.render();
        return app.backend
            .screenToString()
            .split("\n")
            .map((line) => line.replace(/[\uE000-\uF8FF]/gu, "").trim())
            .filter((line) => line !== "");
    };
    const click = async (needle: string, column = 0): Promise<void> => {
        app.render();
        const screen = app.backend.screenToString().split("\n");
        const y = screen.findIndex((line) => line.trimEnd().endsWith(needle));
        const x = screen[y].indexOf(needle) + column;
        for (const action of ["press", "release"] as const) {
            app.backend.simulateMouse({
                kind: "mouse",
                button: "left",
                x: x + 1,
                y: y + 1,
                action,
                shiftKey: false,
                altKey: false,
                ctrlKey: false,
                raw: "",
            });
        }
        await settle();
    };
    tree.setVisible(true);
    await settle();
    return { tree, app, events, executed, selections, rows, lines, click, settle };
}

const family = (): Rows => ({ "": [parentRow("parent", false)], parent: [row("a", false), row("b", false)] });

describe("ExtensionTreeView — checkboxes", () => {
    it("[api:TreeItem.checkboxState] draws the mark; a row without a state has no box", async () => {
        const f = await setup({ "": [row("on", true), row("off", false), row("none")] });
        expect(f.lines()).toEqual(["[✓] on", "[ ] off", "none"]);
    });

    it("[api:TreeView.onDidChangeCheckboxState] a click on the box toggles that row and reports it", async () => {
        const f = await setup(family());
        await f.click("[ ] a", 1);
        expect(f.lines()).toEqual(["[ ] parent", "[✓] a", "[ ] b"]);
        await f.click("[✓] a", 1);
        expect(f.lines()).toEqual(["[ ] parent", "[ ] a", "[ ] b"]);
        expect(f.events).toEqual(["a: 1", "a: 0"]);
    });

    it("a parent's box takes its children along, one unchecked child unchecks it, the last checked one checks it", async () => {
        const f = await setup(family());
        await f.click("[ ] parent", 1);
        expect(f.lines()).toEqual(["[✓] parent", "[✓] a", "[✓] b"]);
        await f.click("[✓] b", 1);
        expect(f.lines()).toEqual(["[ ] parent", "[✓] a", "[ ] b"]);
        await f.click("[ ] b", 1);
        expect(f.lines()).toEqual(["[✓] parent", "[✓] a", "[✓] b"]);
        expect(f.events).toEqual(["parent: 1, a: 1, b: 1", "b: 0, parent: 0", "b: 1, parent: 1"]);
    });

    it("goes through every level both ways; rows without a box don't count and stop it", async () => {
        const f = await setup({
            "": [parentRow("top", false)],
            top: [parentRow("mid", false), row("plain")],
            mid: [row("leaf", false), parentRow("bare")],
            bare: [row("deep", false)],
        });
        await f.click("[ ] leaf", 1);
        expect(f.lines()).toEqual(["[✓] top", "[✓] mid", "[✓] leaf", "bare", "[ ] deep", "plain"]);
        await f.click("[✓] top", 1);
        expect(f.lines()).toEqual(["[ ] top", "[ ] mid", "[ ] leaf", "bare", "[ ] deep", "plain"]);
        await f.click("[ ] deep", 1);
        expect(f.events).toEqual(["leaf: 1, mid: 1, top: 1", "top: 0, mid: 0, leaf: 0", "deep: 1"]);
    });

    it("a parent without its own children's boxes toggles alone", async () => {
        const f = await setup({ "": [parentRow("parent", false)], parent: [row("a")] });
        await f.click("[ ] parent", 1);
        expect(f.events).toEqual(["parent: 1"]);
    });

    it("[api:TreeViewOptions.manageCheckboxStateManually] changes the clicked row only, also under a checked parent", async () => {
        const f = await setup(
            { "": [parentRow("parent", true)], parent: [row("a", false), row("b", false)] },
            { manageCheckboxStateManually: true },
        );
        expect(f.lines()).toEqual(["[✓] parent", "[ ] a", "[ ] b"]);
        await f.click("[✓] parent", 1);
        await f.click("[ ] a", 1);
        await f.click("[ ] b", 1);
        expect(f.lines()).toEqual(["[ ] parent", "[✓] a", "[✓] b"]);
        expect(f.events).toEqual(["parent: 0", "a: 1", "b: 1"]);
    });

    it("children loaded under a checked parent come checked, and the extension hears of the changed ones", async () => {
        const f = await setup({
            "": [parentRow("parent", true, { collapsibleState: 1 })],
            parent: [row("a", false), row("b", true), row("c")],
        });
        expect(f.events).toEqual([]);
        f.tree.focus();
        f.app.sendKey("ArrowRight");
        await f.settle();
        expect(f.lines()).toEqual(["[✓] parent", "[✓] a", "[✓] b", "c"]);
        expect(f.events).toEqual(["a: 1"]);
    });

    it("children loaded under an unchecked parent keep their state", async () => {
        const f = await setup({ "": [parentRow("parent", false)], parent: [row("a", true), row("b", false)] });
        expect(f.lines()).toEqual(["[ ] parent", "[✓] a", "[ ] b"]);
        expect(f.events).toEqual([]);
    });

    it("Space toggles the cursor row's box; on a row without one it expands", async () => {
        const f = await setup({
            "": [
                parentRow("boxed", false, { collapsibleState: 1 }),
                parentRow("plain", undefined, { collapsibleState: 1 }),
            ],
            boxed: [row("hidden", false)],
            plain: [row("shown")],
        });
        f.tree.focus();
        f.app.sendKey("Space");
        await f.settle();
        expect(f.lines()).toEqual(["[✓] boxed", "plain"]);
        f.app.sendKey("ArrowDown");
        f.app.sendKey("Space");
        await f.settle();
        expect(f.lines()).toEqual(["[✓] boxed", "plain", "shown"]);
        expect(f.events).toEqual(["boxed: 1"]);
    });

    it("a click on the box neither runs the command nor selects; a click on the label does and doesn't expand", async () => {
        const f = await setup({
            "": [
                row("first"),
                parentRow("dir", false, { collapsibleState: 1 }),
                row("run", false, { command: { id: "x", title: "X" } }),
            ],
            dir: [row("child", false)],
        });
        await f.click("[ ] run", 1);
        expect(f.executed).toEqual([]);
        expect(f.selections).toEqual([]);
        await f.click("run");
        expect(f.executed).toEqual(["run"]);
        await f.click("dir");
        expect(f.selections).toEqual([["run"], ["dir"]]);
        expect(f.lines()).toEqual(["first", "[ ] dir", "[✓] run"]);
        expect(f.events).toEqual(["run: 1"]);
    });

    it("a refreshed row redraws its box and takes its parents along; the extension made the change and isn't told", async () => {
        const f = await setup(family());
        const [a, b] = f.rows.parent;
        await f.tree.refresh([{ ...a, checked: true }]);
        expect(f.lines()).toEqual(["[ ] parent", "[✓] a", "[ ] b"]);
        await f.tree.refresh([{ ...b, checked: true }]);
        expect(f.lines()).toEqual(["[✓] parent", "[✓] a", "[✓] b"]);
        await f.tree.refresh([{ ...a, checked: false }]);
        expect(f.lines()).toEqual(["[ ] parent", "[ ] a", "[✓] b"]);
        expect(f.events).toEqual([]);
    });

    it("a refresh that keeps the state, or drops the box, leaves the parent alone", async () => {
        const f = await setup({
            "": [parentRow("parent", false)],
            parent: [row("a", true), row("b", true), row("c", false)],
        });
        const [a, , c] = f.rows.parent;
        await f.tree.refresh([{ ...c, checked: undefined }]);
        await f.tree.refresh([{ ...a, label: "renamed" }]);
        expect(f.lines()).toEqual(["[ ] parent", "[✓] renamed", "[✓] b", "c"]);
    });

    it("a row that got a new handle with its new state takes the parent along before it is reread", async () => {
        const f = await setup({ "": [parentRow("parent", true)], parent: [row("a", true), row("b", true)] });
        const renamed = { ...f.rows.parent[0], handle: "a2", label: "a2", checked: false };
        f.rows.parent = [renamed, f.rows.parent[1]];
        await f.tree.refresh([{ ...renamed, previousHandle: "a" }]);
        expect(f.lines()).toEqual(["[ ] parent", "[ ] a2", "[✓] b"]);
        expect(f.events).toEqual([]);
    });

    it("reveal draws a known row as it is, not as the extension last sent it", async () => {
        const f = await setup(family());
        const [parent] = f.rows[""];
        const [a, b] = f.rows.parent;
        await f.tree.refresh([
            { ...a, checked: true },
            { ...b, checked: true },
        ]);
        await f.tree.reveal({
            viewId: "test.view",
            item: { ...a, checked: true },
            parentChain: [parent],
            select: true,
            focus: false,
            expand: false,
        });
        f.tree.treeElement.rerender();
        expect(f.lines()).toEqual(["[✓] parent", "[✓] a", "[✓] b"]);
    });

    it("a new registration brings its own mode", async () => {
        const f = await setup(family());
        const source: IExtensionTreeDataSource = {
            getChildren: (handle) => Promise.resolve(f.rows[handle ?? ""] ?? []),
            executeCommand: () => Promise.resolve(),
            setVisible: () => undefined,
            setExpanded: () => undefined,
            setSelection: () => undefined,
            setCheckboxState: (items) => f.events.push(`second: ${String(items.length)}`),
        };
        f.tree.setSource(source, { canSelectMany: false, manageCheckboxStateManually: true });
        await f.settle();
        await f.click("[ ] parent", 1);
        expect(f.lines()).toEqual(["[✓] parent", "[ ] a", "[ ] b"]);
        expect(f.events).toEqual(["second: 1"]);
    });
});
