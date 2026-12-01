import { describe, expect, it } from "vitest";
import type * as vscode from "vscode";

import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { DocumentRegistry, DocumentSyncTracker } from "./extHostDocuments.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import { ExtensionOwner, type IVscodeHostContext } from "./vscodeHostContext.ts";
import { createWindowNamespace } from "./windowNamespace.ts";
import { WorkspaceConfigStore } from "./workspaceConfigStore.ts";

type NotebookEvent = (
    listener: () => unknown,
    thisArgs?: unknown,
    disposables?: vscode.Disposable[],
) => vscode.Disposable;

/** Members missing from the active part of vscode.d.ts: the runtime is ahead of the declaration. */
interface INotebookEditorsSurface {
    readonly activeNotebookEditor: unknown;
    readonly visibleNotebookEditors: readonly unknown[];
    readonly onDidChangeActiveNotebookEditor: NotebookEvent;
    readonly onDidChangeVisibleNotebookEditors: NotebookEvent;
    readonly onDidChangeNotebookEditorSelection: NotebookEvent;
    readonly onDidChangeNotebookEditorVisibleRanges: NotebookEvent;
}

function makeWindow(): INotebookEditorsSurface {
    const registry = new DocumentRegistry();
    const ctx: IVscodeHostContext = {
        rpc: makeStubRpc().rpc,
        registry,
        documentSync: new DocumentSyncTracker(registry),
        configStore: new WorkspaceConfigStore(),
        disk: createNodeExtHostDisk(),
        owner: new ExtensionOwner(),
    };
    return createWindowNamespace(ctx) as unknown as INotebookEditorsSurface;
}

// No notebook editors: Code Spell Checker subscribes to these at activation and must not throw.
describe("WindowNamespace — notebook editors without notebooks", () => {
    it("there is no active and no visible notebook editor", () => {
        const window = makeWindow();
        expect(window.activeNotebookEditor).toBeUndefined();
        expect(window.visibleNotebookEditors).toStrictEqual([]);
    });

    it.each([
        "onDidChangeActiveNotebookEditor",
        "onDidChangeVisibleNotebookEditors",
        "onDidChangeNotebookEditorSelection",
        "onDidChangeNotebookEditorVisibleRanges",
    ] as const)("%s subscribes and the subscription goes into disposables", (name) => {
        const window = makeWindow();
        const disposables: vscode.Disposable[] = [];
        const subscription = window[name](() => undefined, undefined, disposables);
        expect(disposables).toStrictEqual([subscription]);
        subscription.dispose();
    });
});
