import { describe, expect, it } from "vitest";

import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { DocumentRegistry, DocumentSyncTracker } from "./extHostDocuments.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import { ExtensionOwner, type IVscodeHostContext } from "./vscodeHostContext.ts";
import { TextEditorCursorStyle, TextEditorLineNumbersStyle, Uri } from "./vscodeTypes.ts";
import { createWindowNamespace } from "./windowNamespace.ts";
import { WorkspaceConfigStore } from "./workspaceConfigStore.ts";

const URI = Uri.file("/a.ts").toString();

function makeCtx(user: Record<string, unknown> = {}) {
    const stub = makeStubRpc();
    const registry = new DocumentRegistry();
    const configStore = new WorkspaceConfigStore();
    configStore.setData({ user });
    const ctx: IVscodeHostContext = {
        rpc: stub.rpc,
        registry,
        documentSync: new DocumentSyncTracker(registry),
        configStore,
        disk: createNodeExtHostDisk(),
        owner: new ExtensionOwner(),
    };
    const window = createWindowNamespace(ctx);
    stub.fire("editor.activeEditorChanged", { uri: URI, languageId: "typescript" });
    const editor = window.activeTextEditor!;
    const cursorRequests = () =>
        stub.requests.filter(
            (request) =>
                request.method === "editor.setOptions" &&
                (request.params as { cursorStyle?: number }).cursorStyle !== undefined,
        );
    return { stub, configStore, editor, cursorRequests };
}

describe("WindowNamespace — TextEditor.options.cursorStyle", () => {
    it("[api:TextEditor.options] unset everywhere, the getter reads Line and On, as upstream's defaults", () => {
        const { editor } = makeCtx();
        expect({ ...editor.options }).toStrictEqual({
            cursorStyle: TextEditorCursorStyle.Line,
            lineNumbers: TextEditorLineNumbersStyle.On,
        });
    });

    it("[api:TextEditor.options] unset, setting Line is no change: nothing is sent, the terminal keeps its shape", () => {
        const { editor, cursorRequests } = makeCtx();
        editor.options = { cursorStyle: TextEditorCursorStyle.Line };
        editor.options = { ...editor.options, tabSize: 2 };
        expect(cursorRequests()).toEqual([]);
    });

    it("the getter reads editor.cursorStyle with the document's language override", () => {
        const { editor } = makeCtx({
            "editor.cursorStyle": "line",
            "[typescript]": { "editor.cursorStyle": "underline" },
        });
        expect(editor.options.cursorStyle).toBe(TextEditorCursorStyle.Underline);
    });

    it("an unknown setting value reads as the default Line", () => {
        const { editor } = makeCtx({ "editor.cursorStyle": "beam" });
        expect(editor.options.cursorStyle).toBe(TextEditorCursorStyle.Line);
    });

    it("the setter sends the style with uri and group, and the getter has it at once", () => {
        const { stub, editor } = makeCtx({ "editor.cursorStyle": "line" });
        const options = editor.options;
        options.cursorStyle = TextEditorCursorStyle.Block;
        editor.options = options;

        expect(editor.options.cursorStyle).toBe(TextEditorCursorStyle.Block);
        expect(stub.requests.at(-1)).toEqual({
            method: "editor.setOptions",
            params: { cursorStyle: TextEditorCursorStyle.Block, uri: URI, groupId: 1 },
        });
    });

    it("the style the editor already has is not sent, so it does not become an override", () => {
        const { configStore, editor, cursorRequests } = makeCtx({ "editor.cursorStyle": "line" });
        editor.options = { ...editor.options, tabSize: 2 };
        expect(cursorRequests()).toEqual([]);

        configStore.setData({ user: { "editor.cursorStyle": "block" } });
        expect(editor.options.cursorStyle).toBe(TextEditorCursorStyle.Block);
    });

    it("an override outlives a settings change", () => {
        const { configStore, editor } = makeCtx({ "editor.cursorStyle": "line" });
        editor.options = { cursorStyle: TextEditorCursorStyle.BlockOutline };
        configStore.setData({ user: { "editor.cursorStyle": "underline" } });
        expect(editor.options.cursorStyle).toBe(TextEditorCursorStyle.BlockOutline);
    });

    it("a value outside the enum is neither sent nor kept", () => {
        const { editor, cursorRequests } = makeCtx();
        for (const invalid of [0, 7, 2.5, "2"]) {
            editor.options = { cursorStyle: invalid } as never;
        }
        expect(cursorRequests()).toEqual([]);
        expect(editor.options.cursorStyle).toBe(TextEditorCursorStyle.Line);
    });

    it("other options the extension set stay readable next to the style", () => {
        const { editor } = makeCtx({ "editor.cursorStyle": "block" });
        editor.options = { tabSize: 2, cursorStyle: TextEditorCursorStyle.Underline };
        expect(editor.options).toEqual({
            tabSize: 2,
            indentSize: 2,
            cursorStyle: TextEditorCursorStyle.Underline,
            lineNumbers: TextEditorLineNumbersStyle.On,
        });
        editor.options = { insertSpaces: true };
        expect(editor.options).toEqual({
            tabSize: 2,
            indentSize: 2,
            insertSpaces: true,
            cursorStyle: TextEditorCursorStyle.Underline,
            lineNumbers: TextEditorLineNumbersStyle.On,
        });
    });
});

describe("WindowNamespace — TextEditor.options.lineNumbers", () => {
    it.each([
        ["on", TextEditorLineNumbersStyle.On],
        ["off", TextEditorLineNumbersStyle.Off],
        ["relative", TextEditorLineNumbersStyle.Relative],
        ["interval", TextEditorLineNumbersStyle.Interval],
        ["bogus", TextEditorLineNumbersStyle.On],
    ])("[api:TextEditor.options] editor.lineNumbers %s reads as %i", (setting, expected) => {
        const { editor } = makeCtx({ "editor.lineNumbers": setting });
        expect(editor.options.lineNumbers).toBe(expected);
    });

    it("[api:TextEditor.options] follows a settings change and the document's language override", () => {
        const { configStore, editor } = makeCtx({ "[typescript]": { "editor.lineNumbers": "relative" } });
        expect(editor.options.lineNumbers).toBe(TextEditorLineNumbersStyle.Relative);
        configStore.setData({ user: { "editor.lineNumbers": "off" } });
        expect(editor.options.lineNumbers).toBe(TextEditorLineNumbersStyle.Off);
    });

    it("[api:TextEditor.options] both styles come from the settings of the document's folder", () => {
        const { configStore, editor } = makeCtx();
        const contents = { "editor.lineNumbers": "off", "editor.cursorStyle": "block" };
        configStore.setData({ folders: [{ uri: Uri.file("/").toString(), contents }] });
        expect(editor.options.lineNumbers).toBe(TextEditorLineNumbersStyle.Off);
        expect(editor.options.cursorStyle).toBe(TextEditorCursorStyle.Block);
    });

    it("[api:TextEditor.options] an assigned style reads as the editor's, and nothing goes to the core: Diode draws only plain numbers (#1231)", () => {
        const { stub, editor } = makeCtx({ "editor.lineNumbers": "off" });
        editor.options = { lineNumbers: TextEditorLineNumbersStyle.Relative };
        expect(editor.options.lineNumbers).toBe(TextEditorLineNumbersStyle.Off);
        expect(stub.requests).toEqual([]);
    });
});

describe("WindowNamespace — TextEditor.options assigned in place, as vscodevim does", () => {
    // vscodevim 1.32.4 writes `editor.options.lineNumbers = Relative` (vim.smartRelativeLine) and
    // `editor.options.cursorStyle = style` on every mode change. Upstream's `options` is a live
    // object whose setters apply the value, so writing a member equals reassigning `options`.
    it("[api:TextEditor.options] writing options.lineNumbers on the getter's object reads as the editor's (#1231)", () => {
        const { editor } = makeCtx();
        editor.options.lineNumbers = TextEditorLineNumbersStyle.Relative;
        expect(editor.options.lineNumbers).toBe(TextEditorLineNumbersStyle.On);
    });

    it("[api:TextEditor.options] writing options.cursorStyle on the getter's object reaches the terminal cursor", () => {
        const { editor, cursorRequests } = makeCtx();
        editor.options.cursorStyle = TextEditorCursorStyle.Block;
        expect(editor.options.cursorStyle).toBe(TextEditorCursorStyle.Block);
        expect(cursorRequests().map((request) => request.params)).toEqual([
            { cursorStyle: TextEditorCursorStyle.Block, uri: URI, groupId: 1 },
        ]);
    });

    it("[api:TextEditor.options] a kept options object reads the editor now, and its writes apply", () => {
        const { stub, configStore, editor } = makeCtx();
        const options = editor.options;
        expect("tabSize" in options).toBe(false);
        configStore.setData({ user: { "editor.lineNumbers": "off", "editor.cursorStyle": "underline" } });
        expect(options.lineNumbers).toBe(TextEditorLineNumbersStyle.Off);
        expect(options.cursorStyle).toBe(TextEditorCursorStyle.Underline);

        options.tabSize = 2;
        expect(options.tabSize).toBe(2);
        expect("tabSize" in options).toBe(true);
        expect(stub.requests.at(-1)).toEqual({
            method: "editor.setOptions",
            params: { tabSize: 2, uri: URI, groupId: 1 },
        });
    });
});
