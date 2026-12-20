import { describe, expect, it } from "vitest";
import type * as vscode from "vscode";

import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { DocumentRegistry, DocumentSyncTracker } from "./extHostDocuments.ts";
import type { IStubRpc } from "./testStubRpc.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import { ExtensionOwner, type IVscodeHostContext } from "./vscodeHostContext.ts";
import { MarkdownString, StatusBarAlignment, ThemeColor } from "./vscodeTypes.ts";
import { createWindowNamespace } from "./windowNamespace.ts";
import type { IWireStatusBarItem } from "./wireTypes.ts";
import { WorkspaceConfigStore } from "./workspaceConfigStore.ts";

function makeWindow(): { stub: IStubRpc; window: typeof vscode.window; owner: ExtensionOwner } {
    const stub = makeStubRpc();
    const owner = new ExtensionOwner();
    const registry = new DocumentRegistry();
    const ctx: IVscodeHostContext = {
        rpc: stub.rpc,
        registry,
        documentSync: new DocumentSyncTracker(registry),
        configStore: new WorkspaceConfigStore(),
        disk: createNodeExtHostDisk(),
        owner,
    };
    return { stub, window: createWindowNamespace(ctx), owner };
}

function statusBarTraffic(stub: IStubRpc): { method: string; params: IWireStatusBarItem }[] {
    return stub.notifies
        .filter((n) => n.method.startsWith("window.statusBarItem."))
        .map((n) => ({ method: n.method, params: n.params as IWireStatusBarItem }));
}

function lastUpdate(stub: IStubRpc): IWireStatusBarItem {
    const updates = statusBarTraffic(stub).filter((n) => n.method === "window.statusBarItem.update");
    const last = updates.at(-1);
    if (last === undefined) throw new Error("no window.statusBarItem.update at all");
    return last.params;
}

/** The id the bar sees (`<owner>.<id>`), not the public `item.id`: shows the item and reads the last update. */
function wireId(stub: IStubRpc, item: vscode.StatusBarItem): string {
    item.show();
    return lastUpdate(stub).id;
}

describe("window.createStatusBarItem: item state in the subprocess", () => {
    it("an item created but not shown does not appear on the wire", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.text = "Demo";
        item.name = "Status Bar Demo";
        item.command = "demo.click";

        expect(statusBarTraffic(stub)).toEqual([]);
    });

    it("show() sends the full item state", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem(StatusBarAlignment.Right as vscode.StatusBarAlignment, 100);
        item.text = "$(check) Demo";
        item.name = "Status Bar Demo";
        item.command = "demo.click";
        item.show();

        // toStrictEqual, not toEqual: the message must not carry keys with
        // undefined values; the bar cannot tell them apart from "not set".
        expect(lastUpdate(stub)).toStrictEqual({
            handle: 1,
            id: "status-bar-demo",
            alignment: "right",
            priority: 100,
            text: "$(check) Demo",
            name: "Status Bar Demo",
            command: "demo.click",
        });
    });

    it("an item without name, command and priority has no such keys in the message", () => {
        const { stub, window } = makeWindow();
        window.createStatusBarItem().show();

        expect(lastUpdate(stub)).toStrictEqual({
            handle: 1,
            id: "item-1",
            alignment: "left",
            text: "",
        });
    });

    it("editing a shown item reaches the bar", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.text = "Demo";
        item.show();
        item.text = "Demo 42";

        expect(lastUpdate(stub).text).toBe("Demo 42");
    });

    it("alignment defaults to left, priority is absent", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.text = "Demo";
        item.show();

        const update = lastUpdate(stub);
        expect(update.alignment).toBe("left");
        expect(update.priority).toBeUndefined();
        expect(item.priority).toBeUndefined();
        expect(item.alignment).toBe(StatusBarAlignment.Left);
    });

    it("overload with an explicit id: id is sent as is, alignment and priority are shifted", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem("my.item", StatusBarAlignment.Right as vscode.StatusBarAlignment, 7);
        item.name = "Name ignored, id set explicitly";
        item.show();

        expect(item.priority).toBe(7);
        expect(item.alignment).toBe(StatusBarAlignment.Right);
        expect(lastUpdate(stub)).toMatchObject({ id: "my.item", alignment: "right", priority: 7 });
    });

    it("without a name the id is synthesized from a counter and differs between two items", () => {
        const { stub, window } = makeWindow();
        const first = window.createStatusBarItem();
        const second = window.createStatusBarItem();

        expect(wireId(stub, first)).toBe("item-1");
        expect(wireId(stub, second)).toBe("item-2");
    });

    it("name-based id is stable: same name, same id (survives restart)", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.name = "Status Bar Demo";

        expect(wireId(stub, item)).toBe("status-bar-demo");
    });

    it("a name without Latin letters or digits does not yield an empty id", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.name = "\u041f\u0440\u0438\u0432\u0435\u0442"; // "Privet": no Latin letters or digits

        expect(wireId(stub, item)).toBe("item-1");
    });

    it("set fields read back (extensions do exactly that)", () => {
        const { window } = makeWindow();
        const item = window.createStatusBarItem();
        item.text = "Demo";
        item.name = "Status Bar Demo";
        item.command = "demo.click";

        expect(item.text).toBe("Demo");
        expect(item.name).toBe("Status Bar Demo");
        expect(item.command).toBe("demo.click");
    });

    it("hide() removes the item from the bar, repeated hide is silent", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.show();
        item.hide();
        item.hide();

        expect(statusBarTraffic(stub).map((n) => n.method)).toEqual([
            "window.statusBarItem.update",
            "window.statusBarItem.dispose",
        ]);
    });

    it("editing a hidden item is not sent, and show() brings it back with the new text", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.text = "Demo";
        item.show();
        item.hide();
        item.text = "Demo 42";
        expect(statusBarTraffic(stub)).toHaveLength(2);

        item.show();
        expect(lastUpdate(stub).text).toBe("Demo 42");
    });

    it("repeated show() of a shown item sends nothing extra", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.show();
        item.show();

        expect(statusBarTraffic(stub)).toHaveLength(1);
    });

    it("dispose() of a shown item removes it from the bar", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.show();
        item.dispose();

        expect(statusBarTraffic(stub).map((n) => n.method)).toEqual([
            "window.statusBarItem.update",
            "window.statusBarItem.dispose",
        ]);
    });

    it("dispose() removes the item and the handle becomes inert", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.text = "Demo";
        item.show();
        item.dispose();
        item.text = "Demo 42";
        item.show();
        item.hide();
        item.dispose();

        expect(statusBarTraffic(stub).map((n) => n.method)).toEqual([
            "window.statusBarItem.update",
            "window.statusBarItem.dispose",
        ]);
    });

    it("dispose() of an unshown item sends nothing", () => {
        const { stub, window } = makeWindow();
        window.createStatusBarItem().dispose();

        expect(statusBarTraffic(stub)).toEqual([]);
    });

    it("command as an object: id and arguments are sent", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.command = { title: "Click", command: "demo.click", arguments: [1, "two"] };
        item.show();

        expect(lastUpdate(stub)).toMatchObject({ command: "demo.click", arguments: [1, "two"] });
    });

    it("command as an object without arguments: no arguments key", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.command = { title: "Click", command: "demo.click" };
        item.show();

        expect(lastUpdate(stub).arguments).toBeUndefined();
    });

    it("a cleared command is no longer sent", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.command = "demo.click";
        item.show();
        item.command = undefined;

        expect(lastUpdate(stub).command).toBeUndefined();
    });

    it("accessibilityInformation is accepted, read back and does not touch the wire", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.show();
        const before = statusBarTraffic(stub).length;
        item.accessibilityInformation = { label: "Demo" };

        expect(statusBarTraffic(stub)).toHaveLength(before);
        expect(item.accessibilityInformation).toEqual({ label: "Demo" });
    });

    describe("[api:StatusBarItem.backgroundColor] only the error and warning backgrounds, as upstream", () => {
        it("the error background is read back and sent with the error foreground in place of color", () => {
            const { stub, window } = makeWindow();
            const item = window.createStatusBarItem();
            item.color = "#00ff00";
            item.show();
            const errorBackground = new ThemeColor("statusBarItem.errorBackground");
            item.backgroundColor = errorBackground;

            expect(item.backgroundColor).toBe(errorBackground);
            expect(lastUpdate(stub)).toMatchObject({
                backgroundColor: { $themeColor: "statusBarItem.errorBackground" },
                color: { $themeColor: "statusBarItem.errorForeground" },
            });
            // The item's own color is kept: only the wire gets the imposed one.
            expect(item.color).toBe("#00ff00");
        });

        it("the warning background is sent with the warning foreground", () => {
            const { stub, window } = makeWindow();
            const item = window.createStatusBarItem();
            item.backgroundColor = new ThemeColor("statusBarItem.warningBackground");
            item.show();

            expect(lastUpdate(stub)).toMatchObject({
                backgroundColor: { $themeColor: "statusBarItem.warningBackground" },
                color: { $themeColor: "statusBarItem.warningForeground" },
            });
        });

        it("any other color reads back undefined and puts no background on the wire", () => {
            const { stub, window } = makeWindow();
            const item = window.createStatusBarItem();
            item.show();
            item.backgroundColor = new ThemeColor("statusBarItem.errorBackground");
            item.backgroundColor = new ThemeColor("editor.background");

            expect(item.backgroundColor).toBeUndefined();
            expect(lastUpdate(stub)).not.toHaveProperty("backgroundColor");

            item.backgroundColor = "statusBarItem.errorBackground" as unknown as vscode.ThemeColor;
            expect(item.backgroundColor).toBeUndefined();
            item.backgroundColor = null as unknown as vscode.ThemeColor;
            expect(item.backgroundColor).toBeUndefined();
            // An inherited key is not an allowed id.
            item.backgroundColor = new ThemeColor("toString");
            expect(item.backgroundColor).toBeUndefined();
        });

        it("removing the background brings the item's own color back to the wire", () => {
            const { stub, window } = makeWindow();
            const item = window.createStatusBarItem();
            item.color = new ThemeColor("errorForeground");
            item.backgroundColor = new ThemeColor("statusBarItem.warningBackground");
            item.show();
            item.backgroundColor = undefined;

            expect(lastUpdate(stub)).not.toHaveProperty("backgroundColor");
            expect(lastUpdate(stub).color).toEqual({ $themeColor: "errorForeground" });
        });

        it("setting it on a hidden item sends nothing", () => {
            const { stub, window } = makeWindow();
            const item = window.createStatusBarItem();
            item.backgroundColor = new ThemeColor("statusBarItem.errorBackground");

            expect(statusBarTraffic(stub)).toEqual([]);
        });
    });

    describe("[api:StatusBarItem.tooltip] goes on the wire like text", () => {
        it("a string is sent as a string and read back", () => {
            const { stub, window } = makeWindow();
            const item = window.createStatusBarItem();
            item.show();
            item.tooltip = "Error. Number of fields is not consistent";

            expect(lastUpdate(stub).tooltip).toBe("Error. Number of fields is not consistent");
            expect(item.tooltip).toBe("Error. Number of fields is not consistent");
        });

        it("a MarkdownString is sent as value with its flags, and read back as the same object", () => {
            const { stub, window } = makeWindow();
            const item = window.createStatusBarItem();
            item.show();
            const markdown = new MarkdownString("$(zap) **Column 2**", true);
            markdown.isTrusted = true;
            item.tooltip = markdown;

            expect(lastUpdate(stub).tooltip).toStrictEqual({
                value: "$(zap) **Column 2**",
                isTrusted: true,
                supportThemeIcons: true,
            });
            expect(item.tooltip).toBe(markdown);
        });

        it("trusted commands are sent as given; a markdown-like object without flags has no flag keys", () => {
            const { stub, window } = makeWindow();
            const item = window.createStatusBarItem();
            item.show();
            item.tooltip = { value: "x", isTrusted: { enabledCommands: ["rainbow-csv.CSVLint"] } } as never;
            expect(lastUpdate(stub).tooltip).toStrictEqual({
                value: "x",
                isTrusted: { enabledCommands: ["rainbow-csv.CSVLint"] },
            });

            item.tooltip = { value: "y" } as vscode.MarkdownString;
            expect(lastUpdate(stub).tooltip).toStrictEqual({ value: "y" });
        });

        it("mutating the MarkdownString later reaches the bar only with the next update, as upstream", () => {
            const { stub, window } = makeWindow();
            const item = window.createStatusBarItem();
            item.show();
            const markdown = new MarkdownString("Processing");
            item.tooltip = markdown;
            const sent = statusBarTraffic(stub).length;

            markdown.value = "Done";
            expect(statusBarTraffic(stub)).toHaveLength(sent);

            item.text = "CSVLint";
            expect(lastUpdate(stub).tooltip).toStrictEqual({ value: "Done", supportThemeIcons: false });
        });

        it("undefined clears it: the message has no tooltip key", () => {
            const { stub, window } = makeWindow();
            const item = window.createStatusBarItem();
            item.show();
            item.tooltip = "tip";
            item.tooltip = undefined;

            expect(lastUpdate(stub)).not.toHaveProperty("tooltip");
            expect(item.tooltip).toBeUndefined();
        });

        it("a hidden item sends nothing, and show() carries the current tooltip", () => {
            const { stub, window } = makeWindow();
            const item = window.createStatusBarItem();
            item.tooltip = "tip";
            expect(statusBarTraffic(stub)).toEqual([]);

            item.show();
            expect(lastUpdate(stub).tooltip).toBe("tip");
        });

        it("a value that is neither a string nor markdown is no tooltip", () => {
            const { stub, window } = makeWindow();
            const item = window.createStatusBarItem();
            item.show();
            item.tooltip = { value: 42 } as never;

            expect(lastUpdate(stub)).not.toHaveProperty("tooltip");
        });
    });

    it("color goes on the wire as a CSS string or a theme color id, and is read back", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.show();
        expect(lastUpdate(stub).color).toBeUndefined();

        item.color = "#f44242";
        expect(lastUpdate(stub).color).toBe("#f44242");
        expect(item.color).toBe("#f44242");

        const errorColor = new ThemeColor("errorForeground");
        item.color = errorColor;
        expect(lastUpdate(stub).color).toEqual({ $themeColor: "errorForeground" });
        expect(item.color).toBe(errorColor);

        item.color = undefined;
        expect(lastUpdate(stub)).not.toHaveProperty("color");
    });

    it("renaming a shown item also changes its id on the wire", () => {
        const { stub, window } = makeWindow();
        const item = window.createStatusBarItem();
        item.show();
        expect(lastUpdate(stub).id).toBe("item-1");

        item.name = "Status Bar Demo";
        expect(lastUpdate(stub)).toMatchObject({ id: "status-bar-demo", name: "Status Bar Demo" });
    });

    it("two items keep independent handles", () => {
        const { stub, window } = makeWindow();
        const first = window.createStatusBarItem();
        const second = window.createStatusBarItem();
        first.show();
        second.show();
        first.hide();

        expect(statusBarTraffic(stub).map((n) => [n.method, n.params.handle])).toEqual([
            ["window.statusBarItem.update", 1],
            ["window.statusBarItem.update", 2],
            ["window.statusBarItem.dispose", 1],
        ]);
    });

    it("non-numeric priority does not reach the wire", () => {
        const { stub, window } = makeWindow();
        // An extension may pass anything: types are optional for it.
        const item = window.createStatusBarItem(undefined, Number.NaN);
        item.show();

        expect(lastUpdate(stub).priority).toBeUndefined();
    });

    describe("wire id `<extension id>.<item id>`, like asStatusBarItemIdentifier", () => {
        it("explicit id is prefixed with the owner on the wire", () => {
            const { stub, window, owner } = makeWindow();
            const item = owner.runAs("pub.ext", () => window.createStatusBarItem("my.item"));

            expect(wireId(stub, item)).toBe("pub.ext.my.item");
        });

        it("without a name: owner and counter", () => {
            const { stub, window, owner } = makeWindow();
            const item = owner.runAs("pub.ext", () => window.createStatusBarItem());

            expect(wireId(stub, item)).toBe("pub.ext.item-1");
        });

        it("owner is fixed at creation: a name set later outside the call keeps the id", () => {
            const { stub, window, owner } = makeWindow();
            const item = owner.runAs("pub.ext", () => window.createStatusBarItem());
            item.name = "Status Bar Demo";
            expect(wireId(stub, item)).toBe("pub.ext.status-bar-demo");

            owner.runAs("other.ext", () => {
                item.name = "Renamed";
            });
            expect(lastUpdate(stub).id).toBe("pub.ext.renamed");
        });

        it("same names in different extensions yield different ids", () => {
            const { stub, window, owner } = makeWindow();
            const a = owner.runAs("a.one", () => window.createStatusBarItem());
            const b = owner.runAs("b.two", () => window.createStatusBarItem());
            a.name = "Demo";
            b.name = "Demo";

            expect([wireId(stub, a), wireId(stub, b)]).toEqual(["a.one.demo", "b.two.demo"]);
        });
    });

    describe("[api:StatusBarItem.id] public id, as upstream extHostStatusBar", () => {
        it("without an explicit id it is the extension id, however the item is named", () => {
            const { window, owner } = makeWindow();
            const item = owner.runAs("pub.ext", () => window.createStatusBarItem());
            item.name = "Status Bar Demo";

            expect(item.id).toBe("pub.ext");
        });

        it("an explicit id is returned as given, without the owner prefix", () => {
            const { window, owner } = makeWindow();
            const item = owner.runAs("pub.ext", () => window.createStatusBarItem("my.item"));

            expect(item.id).toBe("my.item");
        });

        it("an item made outside any extension (the host's own, like the status message) has an empty id", () => {
            const { window } = makeWindow();

            expect(window.createStatusBarItem().id).toBe("");
        });

        it("is read-only: assigning it throws in strict code", () => {
            const { window, owner } = makeWindow();
            const item = owner.runAs("pub.ext", () => window.createStatusBarItem());

            expect(() => {
                (item as { id: string }).id = "other";
            }).toThrow(TypeError);
        });
    });
});
