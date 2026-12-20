/* eslint-disable @typescript-eslint/no-deprecated -- the deprecated `TextEditor.show`/`hide` are exactly what this suite tests. */
import { describe, expect, it } from "vitest";

import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { DocumentRegistry, DocumentSyncTracker } from "./extHostDocuments.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import { ExtensionOwner, type IVscodeHostContext } from "./vscodeHostContext.ts";
import { Uri, ViewColumn } from "./vscodeTypes.ts";
import { createWindowNamespace } from "./windowNamespace.ts";
import { WorkspaceConfigStore } from "./workspaceConfigStore.ts";

const A = Uri.file("/p/a.ts").toString();
const B = Uri.file("/p/b.ts").toString();

function tab(uri: string, isActive: boolean) {
    return { uri, label: uri.slice(uri.lastIndexOf("/") + 1), isActive, isDirty: false, kind: "text" };
}

/** `a.ts` is active in group 1 (column 1); group 2 (column 2) shows `a.ts` and `b.ts`. */
function makeEditorOfA() {
    const stub = makeStubRpc();
    const registry = new DocumentRegistry();
    const ctx: IVscodeHostContext = {
        rpc: stub.rpc,
        registry,
        documentSync: new DocumentSyncTracker(registry),
        configStore: new WorkspaceConfigStore(),
        disk: createNodeExtHostDisk(),
        owner: new ExtensionOwner(),
    };
    const window = createWindowNamespace(ctx);
    stub.fire("editor.activeEditorChanged", { uri: A, languageId: "typescript" });
    stub.fire("editor.layoutChanged", {
        groups: [
            { groupId: 1, viewColumn: 1, isActive: true, tabs: [tab(A, true)] },
            { groupId: 2, viewColumn: 2, isActive: false, tabs: [tab(A, false), tab(B, true)] },
        ],
    });
    return { stub, editor: window.activeTextEditor! };
}

/** Lets a rejected host reply settle: an unhandled one would fail the test. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("WindowNamespace — TextEditor.show and TextEditor.hide (deprecated)", () => {
    it("[api:TextEditor.show] without a column shows the editor's document in the active group with focus", () => {
        const { stub, editor } = makeEditorOfA();

        editor.show();

        expect(stub.requests).toStrictEqual([
            { method: "editor.showTextDocument", params: { uri: A, preserveFocus: false } },
        ]);
    });

    it("[api:TextEditor.show] passes the column on as showTextDocument does", () => {
        const { stub, editor } = makeEditorOfA();

        editor.show(ViewColumn.Beside);

        expect(stub.requests).toEqual([
            {
                method: "editor.showTextDocument",
                params: { uri: A, viewColumn: ViewColumn.Beside, preserveFocus: false },
            },
        ]);
    });

    it("[api:TextEditor.hide] closes the tab of this editor in its own group only", () => {
        const { stub, editor } = makeEditorOfA();

        editor.hide();

        expect(stub.requests).toEqual([{ method: "editor.closeTabs", params: { tabs: [{ groupId: 1, uri: A }] } }]);
    });

    it("[api:TextEditor.show] [api:TextEditor.hide] a closed editor asks the host for nothing", () => {
        const { stub, editor } = makeEditorOfA();
        stub.fire("editor.layoutChanged", {
            groups: [{ groupId: 2, viewColumn: 1, isActive: true, tabs: [tab(A, false), tab(B, true)] }],
        });

        editor.show();
        editor.hide();

        expect(stub.requests).toEqual([]);
    });

    it("[api:TextEditor.show] [api:TextEditor.hide] a host failure does not reach the extension", async () => {
        const { stub, editor } = makeEditorOfA();
        stub.responder = () => Promise.reject(new Error("host failed"));

        editor.show();
        editor.hide();
        await settle();

        expect(stub.requests.map((r) => r.method)).toEqual(["editor.showTextDocument", "editor.closeTabs"]);
    });
});
