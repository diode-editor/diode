import { describe, expect, it } from "vitest";
import type * as vscode from "vscode";

import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { DocumentRegistry, DocumentSyncTracker } from "./extHostDocuments.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import { ExtensionOwner } from "./vscodeHostContext.ts";
import { Uri } from "./vscodeTypes.ts";
import { WorkspaceConfigStore } from "./workspaceConfigStore.ts";
import { createWorkspaceNamespace } from "./workspaceNamespace.ts";

function makeWorkspace() {
    const stub = makeStubRpc();
    const registry = new DocumentRegistry();
    const workspace = createWorkspaceNamespace({
        rpc: stub.rpc,
        registry,
        documentSync: new DocumentSyncTracker(registry),
        configStore: new WorkspaceConfigStore(),
        disk: createNodeExtHostDisk(),
        owner: new ExtensionOwner(),
    });
    return { stub, workspace };
}

const memfs = (text: string): vscode.FileSystemProvider =>
    ({
        onDidChangeFile: () => ({ dispose: () => undefined }),
        readFile: () => new TextEncoder().encode(text),
    }) as unknown as vscode.FileSystemProvider;

describe("WorkspaceNamespace — workspace.fs sends workspace.fs.activateProvider [api:workspace.fs]", () => {
    it("on a scheme without a provider, and reads through the provider registered before the answer", async () => {
        const { stub, workspace } = makeWorkspace();
        stub.responder = (method) => {
            if (method === "workspace.fs.activateProvider") workspace.registerFileSystemProvider("memfs", memfs("A"));
            return null;
        };

        const bytes = await workspace.fs.readFile(Uri.parse("memfs:/a.txt") as unknown as vscode.Uri);

        expect(new TextDecoder().decode(bytes)).toBe("A");
        expect(stub.requests).toEqual([{ method: "workspace.fs.activateProvider", params: { scheme: "memfs" } }]);
    });

    it("not for a scheme that already has one", async () => {
        const { stub, workspace } = makeWorkspace();
        workspace.registerFileSystemProvider("memfs", memfs("A"));

        await workspace.fs.readFile(Uri.parse("memfs:/a.txt") as unknown as vscode.Uri);

        expect(stub.requests.filter((r) => r.method === "workspace.fs.activateProvider")).toEqual([]);
    });
});
