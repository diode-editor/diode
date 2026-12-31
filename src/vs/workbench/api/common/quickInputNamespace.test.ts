import { describe, expect, it } from "vitest";
import type * as vscode from "vscode";

import { flushMicrotasks } from "../../../../TestUtils/timing.ts";

import { createQuickInputApi, toWireQuickPickItem, toWireValidation } from "./quickInputNamespace.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import {
    CancellationTokenSource,
    InputBoxValidationSeverity,
    QuickPickItemKind,
    ThemeColor,
    ThemeIcon,
    Uri,
} from "./vscodeTypes.ts";

function makeApi() {
    const stub = makeStubRpc();
    return { stub, api: createQuickInputApi(stub.rpc) };
}

/** The host reply is resolved by hand — it keeps the prompt open while validation requests run. */
function pendingAnswer(): { promise: Promise<unknown>; answer: (value: unknown) => void } {
    let answer!: (value: unknown) => void;
    const promise = new Promise<unknown>((resolve) => {
        answer = resolve;
    });
    return { promise, answer };
}

function lastRequest(stub: ReturnType<typeof makeStubRpc>, method: string): Record<string, unknown> {
    const found = [...stub.requests].reverse().find((r) => r.method === method);
    if (found === undefined) throw new Error(`no request "${method}"`);
    return found.params as Record<string, unknown>;
}

describe("toWireValidation", () => {
    it("a bare string is an error", () => {
        expect(toWireValidation("not allowed")).toEqual({ message: "not allowed", severity: "error" });
    });

    it("an empty string, null and undefined mean the value is fine", () => {
        expect(toWireValidation("")).toBeNull();
        expect(toWireValidation(null)).toBeNull();
        expect(toWireValidation(undefined)).toBeNull();
    });

    it("the object form carries its own severity", () => {
        expect(toWireValidation({ message: "oops", severity: InputBoxValidationSeverity.Warning } as never)).toEqual({
            message: "oops",
            severity: "warning",
        });
        expect(
            toWireValidation({ message: "for your information", severity: InputBoxValidationSeverity.Info } as never),
        ).toEqual({ message: "for your information", severity: "info" });
        expect(toWireValidation({ message: "trouble", severity: InputBoxValidationSeverity.Error } as never)).toEqual({
            message: "trouble",
            severity: "error",
        });
    });

    it("an object without a meaningful message means the value is fine", () => {
        expect(toWireValidation({ message: "", severity: InputBoxValidationSeverity.Error } as never)).toBeNull();
        expect(toWireValidation({ severity: InputBoxValidationSeverity.Error } as never)).toBeNull();
    });

    it("an unknown severity is treated as an error", () => {
        expect(toWireValidation({ message: "x", severity: 99 } as never)).toEqual({ message: "x", severity: "error" });
    });
});

describe("toWireQuickPickItem", () => {
    it("a string item is its own label", () => {
        expect(toWireQuickPickItem("apple")).toEqual({ label: "apple" });
    });

    it("[api:QuickPickItem.alwaysShow] description, detail and alwaysShow go as is: the host decides what a row shows", () => {
        expect(toWireQuickPickItem({ label: "TS", description: "", detail: "details", alwaysShow: true })).toEqual({
            label: "TS",
            description: "",
            detail: "details",
            alwaysShow: true,
        });
    });

    it("alwaysShow is off unless set", () => {
        expect(toWireQuickPickItem({ label: "TS" })).toEqual({ label: "TS", alwaysShow: false });
    });
});

describe("window.showInputBox (shim)", () => {
    it("sends options to the host and resolves with the input", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ value: "Ada" });
        const result = await api.showInputBox({
            title: "Your name",
            prompt: "What should we call you",
            placeHolder: "name",
            value: "seed",
            valueSelection: [1, 3],
        });
        expect(result).toBe("Ada");
        expect(lastRequest(stub, "window.showInputBox")).toMatchObject({
            title: "Your name",
            prompt: "What should we call you",
            placeHolder: "name",
            value: "seed",
            valueSelection: [1, 3],
            validates: false,
        });
    });

    it("host cancellation gives undefined", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ value: null });
        await expect(api.showInputBox({})).resolves.toBeUndefined();
    });

    it("an empty string is not a cancellation", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ value: "" });
        await expect(api.showInputBox({})).resolves.toBe("");
    });

    it("password is sent to the host as a boolean, the host draws the mask", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ value: "hunter2" });

        await api.showInputBox({ password: true });
        expect(lastRequest(stub, "window.showInputBox").password).toBe(true);

        await api.showInputBox({});
        expect(lastRequest(stub, "window.showInputBox").password).toBe(false);
    });

    it("the presence of validateInput is declared to the host as a flag", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ value: "x" });
        await api.showInputBox({ validateInput: () => null });
        expect(lastRequest(stub, "window.showInputBox").validates).toBe(true);
    });

    it("the host asks for validation by handle and gets a parsed answer", async () => {
        const { stub, api } = makeApi();
        let handle = 0;
        stub.responder = (_method, params) => {
            handle = (params as { handle: number }).handle;
            return { value: "x" };
        };
        const pending = api.showInputBox({
            validateInput: (value) => (value === "bad" ? "Digits only" : null),
        });
        await pending;
        // The validator lives until the prompt closes: ask under the same handle.
        const { api: api2, stub: stub2 } = makeApi();
        let liveHandle = 0;
        const show = pendingAnswer();
        stub2.responder = (_m, params) => {
            liveHandle = (params as { handle: number }).handle;
            return show.promise;
        };
        const live = api2.showInputBox({ validateInput: (value) => (value === "bad" ? "Digits only" : null) });
        await Promise.resolve();
        await expect(
            stub2.callRequest("window.inputBox.validate", { handle: liveHandle, value: "bad" }),
        ).resolves.toEqual({ message: "Digits only", severity: "error" });
        await expect(
            stub2.callRequest("window.inputBox.validate", { handle: liveHandle, value: "8080" }),
        ).resolves.toBeNull();
        show.answer({ value: "8080" });
        await live;
        expect(handle).toBeGreaterThan(0);
    });

    it("validation with an async validator waits for its answer", async () => {
        const { stub, api } = makeApi();
        let liveHandle = 0;
        const show = pendingAnswer();
        stub.responder = (_m, params) => {
            liveHandle = (params as { handle: number }).handle;
            return show.promise;
        };
        const live = api.showInputBox({
            validateInput: async (value) => (value === "" ? null : `Checked: ${value}`),
        });
        await Promise.resolve();
        await expect(
            stub.callRequest("window.inputBox.validate", { handle: liveHandle, value: "ab" }),
        ).resolves.toEqual({ message: "Checked: ab", severity: "error" });
        show.answer({ value: "ab" });
        await live;
    });

    it("a validation request with a foreign or closed handle is fine", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ value: "x" });
        await api.showInputBox({ validateInput: () => "not allowed" });
        await expect(stub.callRequest("window.inputBox.validate", { handle: 1, value: "y" })).resolves.toBeNull();
        await expect(stub.callRequest("window.inputBox.validate", { handle: 999, value: "y" })).resolves.toBeNull();
    });

    it("garbage validation params do not break the shim", async () => {
        const { stub } = makeApi();
        await expect(stub.callRequest("window.inputBox.validate", {})).resolves.toBeNull();
        await expect(stub.callRequest("window.inputBox.validate", { handle: 1 })).resolves.toBeNull();
    });

    it("the cancellation token sends the host a dismissal with its handle", async () => {
        const { stub, api } = makeApi();
        const show = pendingAnswer();
        let liveHandle = 0;
        stub.responder = (_m, params) => {
            liveHandle = (params as { handle: number }).handle;
            return show.promise;
        };
        const source = new CancellationTokenSource();
        const pending = api.showInputBox({}, source.token as unknown as vscode.CancellationToken);
        await Promise.resolve();
        source.cancel();
        expect(stub.notifies).toContainEqual({
            method: "window.quickInput.cancel",
            params: { handle: liveHandle },
        });
        show.answer({ value: null });
        await expect(pending).resolves.toBeUndefined();
    });

    it("with no options at all the input box opens with defaults", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ value: "x" });
        await expect(api.showInputBox()).resolves.toBe("x");
        expect(lastRequest(stub, "window.showInputBox")).toMatchObject({ validates: false });
    });

    it("the input box handle grows monotonically, two boxes are not confused", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ value: "x" });
        await api.showInputBox({});
        const first = lastRequest(stub, "window.showInputBox").handle as number;
        await api.showInputBox({});
        const second = lastRequest(stub, "window.showInputBox").handle as number;
        expect(second).toBeGreaterThan(first);
    });

    it("a non-string value in a validation request does not reach the validator", async () => {
        const { stub, api } = makeApi();
        const show = pendingAnswer();
        let liveHandle = 0;
        let asked = 0;
        stub.responder = (_m, params) => {
            liveHandle = (params as { handle: number }).handle;
            return show.promise;
        };
        const live = api.showInputBox({
            validateInput: () => {
                asked++;
                return "not allowed";
            },
        });
        await Promise.resolve();
        await expect(
            stub.callRequest("window.inputBox.validate", { handle: liveHandle, value: 7 }),
        ).resolves.toBeNull();
        expect(asked).toBe(0);
        show.answer({ value: "x" });
        await live;
    });

    it("a token cancelled AFTER the input box closes no longer writes to the host", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ value: "x" });
        const source = new CancellationTokenSource();
        await api.showInputBox({}, source.token as unknown as vscode.CancellationToken);
        source.cancel();
        expect(stub.notifies.filter((n) => n.method === "window.quickInput.cancel")).toHaveLength(0);
    });

    it("an already cancelled token does not open the input box at all", async () => {
        const { stub, api } = makeApi();
        const source = new CancellationTokenSource();
        source.cancel();
        await expect(
            api.showInputBox({}, source.token as unknown as vscode.CancellationToken),
        ).resolves.toBeUndefined();
        expect(stub.requests).toHaveLength(0);
    });
});

describe("window.showQuickPick (shim)", () => {
    it("an already cancelled token does not open the picker at all", async () => {
        const { stub, api } = makeApi();
        const source = new CancellationTokenSource();
        source.cancel();
        await expect(
            api.showQuickPick(["apple"], {}, source.token as unknown as vscode.CancellationToken),
        ).resolves.toBeUndefined();
        expect(stub.requests).toHaveLength(0);
    });

    it("[api:window.showQuickPick] [api:QuickPickOptions.prompt] [api:QuickPickOptions.matchOnDescription] [api:QuickPickOptions.matchOnDetail] prompt and the search options go to the host", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: [1] });
        const items = [
            { label: "main", description: "origin/main" },
            { label: "dev", detail: "feature work", alwaysShow: true },
        ];
        await expect(
            api.showQuickPick(items, { matchOnDescription: true, matchOnDetail: true, prompt: "Pick a branch" }),
        ).resolves.toBe(items[1]);
        expect(lastRequest(stub, "window.showQuickPick")).toMatchObject({
            prompt: "Pick a branch",
            matchOnDescription: true,
            matchOnDetail: true,
            items: [
                { label: "main", description: "origin/main", alwaysShow: false },
                { label: "dev", detail: "feature work", alwaysShow: true },
            ],
        });
    });

    it("without options only the label is searched, as upstream's showQuickPick", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: null });
        await api.showQuickPick(["a"], { canPickMany: true });
        const request = lastRequest(stub, "window.showQuickPick");
        expect(request).toMatchObject({ matchOnDescription: false, matchOnDetail: false });
        expect(request.prompt).toBeUndefined();
    });

    it("promised items bring detail and alwaysShow with them", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => new Promise(() => undefined);
        void api.showQuickPick(Promise.resolve([{ label: "dev", detail: "feature work", alwaysShow: true }]), {
            matchOnDetail: true,
        });
        await flushMicrotasks();
        expect(lastRequest(stub, "window.showQuickPick")).toMatchObject({ matchOnDetail: true, items: [] });
        expect(stub.notifies.at(-1)?.params).toMatchObject({
            items: [{ label: "dev", detail: "feature work", alwaysShow: true }],
        });
    });

    it("strings: resolves with the picked string", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: [1] });
        await expect(api.showQuickPick(["apple", "banana", "cherry"])).resolves.toBe("banana");
    });

    it("items: returns THE SAME object the extension sent", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: [2] });
        const items = [{ label: "a" }, { label: "b" }, { label: "c" }];
        await expect(api.showQuickPick(items)).resolves.toBe(items[2]);
    });

    it("separators are not picked: their labels ride on the next item, answer indices refer to the remaining items", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: [1] });
        // Shape of `Go: Choose Go Environment`: group headers between the options.
        const items: vscode.QuickPickItem[] = [
            { label: "Locally discovered", kind: QuickPickItemKind.Separator },
            { label: "go1.27.2" },
            { label: "Downloadable", kind: QuickPickItemKind.Separator },
            { label: "go1.26.0", kind: QuickPickItemKind.Default },
            { label: "Trailing", kind: QuickPickItemKind.Separator },
        ];
        await expect(api.showQuickPick(items)).resolves.toBe(items[3]);
        expect(lastRequest(stub, "window.showQuickPick").items).toEqual([
            { label: "go1.27.2", alwaysShow: false, separatorLabel: "Locally discovered" },
            { label: "go1.26.0", alwaysShow: false, separatorLabel: "Downloadable" },
        ]);
    });

    it("promised items carry their separators too; `picked` on a separator is ignored", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => new Promise(() => undefined);
        const items: vscode.QuickPickItem[] = [
            { label: "", kind: QuickPickItemKind.Separator, picked: true },
            { label: "a", picked: true },
            { label: "b" },
        ];
        void api.showQuickPick(Promise.resolve(items), { canPickMany: true });
        await Promise.resolve();
        await Promise.resolve();
        expect(stub.notifies.at(-1)?.params).toEqual({
            handle: 1,
            items: [
                { label: "a", alwaysShow: false, separatorLabel: "" },
                { label: "b", alwaysShow: false },
            ],
            picked: [0],
        });
    });

    it("cancellation gives undefined", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: null });
        await expect(api.showQuickPick(["a"])).resolves.toBeUndefined();
    });

    it("canPickMany resolves with an array, an empty selection with an empty array", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: [0, 2] });
        await expect(api.showQuickPick(["a", "b", "c"], { canPickMany: true })).resolves.toEqual(["a", "c"]);
        stub.responder = () => ({ indices: [] });
        await expect(api.showQuickPick(["a", "b", "c"], { canPickMany: true })).resolves.toEqual([]);
    });

    it("a cancelled canPickMany gives undefined, not an empty array", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: null });
        await expect(api.showQuickPick(["a"], { canPickMany: true })).resolves.toBeUndefined();
    });

    it("a promised list opens the picker at once, its items follow, and the answer indexes them", async () => {
        const { stub, api } = makeApi();
        const show = pendingAnswer();
        stub.responder = () => show.promise;
        const pending = api.showQuickPick(Promise.resolve(["ready-1", "ready-2"]));
        expect(lastRequest(stub, "window.showQuickPick")).toMatchObject({ items: [], itemsPending: true });
        await Promise.resolve();
        await Promise.resolve();
        expect(stub.notifies.at(-1)).toEqual({
            method: "window.showQuickPick.items",
            params: { handle: 1, items: [{ label: "ready-1" }, { label: "ready-2" }], picked: [] },
        });
        show.answer({ indices: [1] });
        await expect(pending).resolves.toBe("ready-2");
    });

    it("a rejected list dismisses the picker and rejects the caller, as upstream", async () => {
        const { stub, api } = makeApi();
        const show = pendingAnswer();
        stub.responder = () => show.promise;
        const pending = api.showQuickPick(Promise.reject(new Error("no list")));
        await Promise.resolve();
        await Promise.resolve();
        expect(stub.notifies.at(-1)).toEqual({ method: "window.quickInput.cancel", params: { handle: 1 } });
        show.answer({ indices: null });
        await expect(pending).rejects.toThrow("no list");
    });

    it("a promise that never settles still opens the picker, and the host's cancel settles it", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: null });
        await expect(api.showQuickPick(new Promise<string[]>(() => undefined))).resolves.toBeUndefined();
        expect(lastRequest(stub, "window.showQuickPick")).toMatchObject({ itemsPending: true });
    });

    it("[api:window.showQuickPick] onDidSelectItem gets the extension's own item; another handle's event does not reach it", async () => {
        const { stub, api } = makeApi();
        const show = pendingAnswer();
        stub.responder = () => show.promise;
        const beta = { label: "beta" };
        const seen: unknown[] = [];
        const pending = api.showQuickPick(["alpha", beta], {
            onDidSelectItem: (item: unknown) => {
                seen.push(item);
            },
        } as vscode.QuickPickOptions);
        stub.fire("window.showQuickPick.didSelectItem", { handle: 1, index: 1 });
        stub.fire("window.showQuickPick.didSelectItem", { handle: 99, index: 0 });
        expect(seen).toEqual([beta]);
        show.answer({ indices: null });
        await pending;
        stub.fire("window.showQuickPick.didSelectItem", { handle: 1, index: 0 });
        expect(seen).toEqual([beta]);
    });

    it("a garbage or out-of-range selection does not reach onDidSelectItem", async () => {
        const { stub, api } = makeApi();
        const show = pendingAnswer();
        stub.responder = () => show.promise;
        const seen: unknown[] = [];
        const pending = api.showQuickPick(["alpha"], {
            onDidSelectItem: (item: unknown) => {
                seen.push(item);
            },
        } as vscode.QuickPickOptions);
        stub.fire("window.showQuickPick.didSelectItem", { handle: 1, index: "0" });
        stub.fire("window.showQuickPick.didSelectItem", { handle: 1, index: 7 });
        expect(seen).toEqual([]);
        show.answer({ indices: null });
        await pending;
    });

    it("a selection is fine without options or without a listener", async () => {
        const { stub, api } = makeApi();
        const show = pendingAnswer();
        stub.responder = () => show.promise;
        const bare = api.showQuickPick(["alpha"]);
        const noListener = api.showQuickPick(["alpha"], {});
        stub.fire("window.showQuickPick.didSelectItem", { handle: 1, index: 0 });
        stub.fire("window.showQuickPick.didSelectItem", { handle: 2, index: 0 });
        show.answer({ indices: null });
        await Promise.all([bare, noListener]);
    });

    it("a list given as an array needs no items notification", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: null });
        await api.showQuickPick(["a"]);
        await flushMicrotasks();
        expect(stub.notifies.filter((n) => n.method === "window.showQuickPick.items")).toEqual([]);
    });

    it("the caller gets the very error of the items promise", async () => {
        const { stub, api } = makeApi();
        const show = pendingAnswer();
        stub.responder = () => show.promise;
        const failure = new Error("no list");
        const pending = api.showQuickPick(Promise.reject(failure));
        await flushMicrotasks();
        show.answer({ indices: null });
        await expect(pending).rejects.toBe(failure);
    });

    it("resourceUri with a real Uri: no label of its own, the folder is the description", () => {
        const relative = (uri: vscode.Uri): string => uri.fsPath;
        expect(toWireQuickPickItem({ resourceUri: Uri.file("/w/src/a.ts") } as never, relative)).toMatchObject({
            label: "a.ts",
            description: "/w/src",
        });
        expect(toWireQuickPickItem({ resourceUri: Uri.file("/a.ts") } as never, relative)).toMatchObject({
            label: "a.ts",
            description: "/",
        });
    });

    it("without a relative-path function the full path describes the item", async () => {
        const fileUri = Uri.file("/w/a.ts") as unknown as vscode.Uri;
        expect(toWireQuickPickItem({ label: "own", resourceUri: fileUri })).toMatchObject({
            label: "own",
            description: "/w/a.ts",
        });
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: null });
        await api.showQuickPick([{ label: "own", resourceUri: fileUri }]);
        expect(lastRequest(stub, "window.showQuickPick").items).toMatchObject([
            { label: "own", description: "/w/a.ts" },
        ]);
    });

    it("[api:window.createQuickPick] resourceUri gives an item its label and description", () => {
        const fileUri = {
            path: "/w/src/a.ts",
            fsPath: "/w/src/a.ts",
            with: () => ({ path: "/w/src", fsPath: "/w/src" }),
        } as unknown as vscode.Uri;
        const relative = (uri: vscode.Uri): string => uri.fsPath.replace("/w/", "");
        expect(toWireQuickPickItem({ label: "", resourceUri: fileUri }, relative)).toMatchObject({
            label: "a.ts",
            description: "src",
        });
        expect(toWireQuickPickItem({ label: "own", resourceUri: fileUri }, relative)).toMatchObject({
            label: "own",
            description: "src/a.ts",
        });
        expect(toWireQuickPickItem({ label: "own", description: "d", resourceUri: fileUri }, relative)).toMatchObject({
            label: "own",
            description: "d",
        });
    });

    it("[api:QuickPickItem.iconPath] a ThemeIcon is sent with its color, an image is not", () => {
        const image = Uri.file("/w/a.svg");
        const iconOf = (iconPath: unknown): unknown => toWireQuickPickItem({ label: "a", iconPath } as never).icon;
        expect(iconOf(new ThemeIcon("tag"))).toEqual({ id: "tag" });
        expect(iconOf(new ThemeIcon("tag", new ThemeColor("charts.red")))).toEqual({ id: "tag", color: "charts.red" });
        for (const nothing of [image, { light: image, dark: image }, null, undefined]) {
            expect(iconOf(nothing)).toBeUndefined();
        }
    });

    it("[api:QuickPickItem.resourceUri] the resource goes along for the file icon, whatever the label", () => {
        const resourceUri = Uri.file("/w/a.ts");
        for (const label of ["", "own"]) {
            expect(toWireQuickPickItem({ label, resourceUri, iconPath: ThemeIcon.File } as never)).toMatchObject({
                icon: { id: "file" },
                resourceUri: "file:///w/a.ts",
            });
        }
    });

    it("pre-picked items are sent as indices, and only with canPickMany", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: [] });
        const items = [{ label: "a" }, { label: "b", picked: true }, { label: "c", picked: true }];
        await api.showQuickPick(items, { canPickMany: true });
        expect(lastRequest(stub, "window.showQuickPick").picked).toEqual([1, 2]);

        await api.showQuickPick(items);
        expect(lastRequest(stub, "window.showQuickPick").picked).toEqual([]);
    });

    it("an out-of-range index is dropped, not turned into undefined", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: [0, 99] });
        await expect(api.showQuickPick(["a", "b"], { canPickMany: true })).resolves.toEqual(["a"]);
    });

    it("an index equal to the list length is out of range too", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: [2] });
        await expect(api.showQuickPick(["a", "b"], { canPickMany: true })).resolves.toEqual([]);
    });

    it("a string list has no pre-picked items", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: [] });
        await api.showQuickPick(["a", "b"], { canPickMany: true });
        expect(lastRequest(stub, "window.showQuickPick").picked).toEqual([]);
    });

    it("with no options at all the list opens with defaults", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: [0] });
        await expect(api.showQuickPick(["a"])).resolves.toBe("a");
        expect(lastRequest(stub, "window.showQuickPick")).toMatchObject({ canPickMany: false, picked: [] });
    });

    it("the list handle grows monotonically", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: null });
        await api.showQuickPick(["a"]);
        const first = lastRequest(stub, "window.showQuickPick").handle as number;
        await api.showQuickPick(["a"]);
        const second = lastRequest(stub, "window.showQuickPick").handle as number;
        expect(second).toBeGreaterThan(first);
    });

    it("a token cancelled AFTER the list closes no longer writes to the host", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: null });
        const source = new CancellationTokenSource();
        await api.showQuickPick(["a"], {}, source.token as unknown as vscode.CancellationToken);
        source.cancel();
        expect(stub.notifies.filter((n) => n.method === "window.quickInput.cancel")).toHaveLength(0);
    });

    it("title and placeholder are sent to the host", async () => {
        const { stub, api } = makeApi();
        stub.responder = () => ({ indices: null });
        await api.showQuickPick(["a"], { title: "Who", placeHolder: "Pick one" });
        expect(lastRequest(stub, "window.showQuickPick")).toMatchObject({
            title: "Who",
            placeHolder: "Pick one",
            canPickMany: false,
        });
    });

    it("a token cancelled while the list is being computed dismisses the open picker", async () => {
        const { stub, api } = makeApi();
        const show = pendingAnswer();
        stub.responder = () => show.promise;
        const source = new CancellationTokenSource();
        const pending = api.showQuickPick(
            new Promise<string[]>(() => undefined),
            {},
            source.token as unknown as vscode.CancellationToken,
        );
        source.cancel();
        expect(stub.notifies.at(-1)).toEqual({ method: "window.quickInput.cancel", params: { handle: 1 } });
        show.answer({ indices: null });
        await expect(pending).resolves.toBeUndefined();
    });

    it("the cancellation token sends the host a dismissal", async () => {
        const { stub, api } = makeApi();
        const show = pendingAnswer();
        stub.responder = () => show.promise;
        const source = new CancellationTokenSource();
        const pending = api.showQuickPick(["a"], {}, source.token as unknown as vscode.CancellationToken);
        await Promise.resolve();
        source.cancel();
        expect(stub.notifies.filter((n) => n.method === "window.quickInput.cancel")).toHaveLength(1);
        show.answer({ indices: null });
        await expect(pending).resolves.toBeUndefined();
    });
});

describe("ignoreFocusOut of the promise flavors", () => {
    it("[api:QuickPickOptions.ignoreFocusOut] [api:InputBoxOptions.ignoreFocusOut] goes to the host only when given", async () => {
        const { stub, api } = makeApi();
        for (const ignoreFocusOut of [true, undefined]) {
            await Promise.all([api.showInputBox({ ignoreFocusOut }), api.showQuickPick(["a"], { ignoreFocusOut })]);
            expect(lastRequest(stub, "window.showInputBox").ignoreFocusOut).toBe(ignoreFocusOut);
            expect(lastRequest(stub, "window.showQuickPick").ignoreFocusOut).toBe(ignoreFocusOut);
        }
        await Promise.all([api.showInputBox(), api.showQuickPick(["a"])]);
        expect(lastRequest(stub, "window.showInputBox").ignoreFocusOut).toBeUndefined();
        expect(lastRequest(stub, "window.showQuickPick").ignoreFocusOut).toBeUndefined();
    });
});
