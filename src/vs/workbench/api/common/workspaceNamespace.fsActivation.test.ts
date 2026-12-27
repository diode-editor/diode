import { describe, expect, it } from "vitest";
import type * as vscode from "vscode";

import { MemFsProvider } from "../../../../TestUtils/memFsProviderFixture.ts";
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
});

describe("WorkspaceNamespace — registerFileSystemProvider passes isCaseSensitive to workspace.fs [api:workspace.registerFileSystemProvider]", () => {
    it.each([
        { options: undefined, copied: undefined },
        { options: { isCaseSensitive: true }, copied: "</a.txt>" },
    ])("options $options: the target of a case-only copy is $copied", async ({ options, copied }) => {
        const { workspace } = makeWorkspace();
        const provider = new MemFsProvider().seed("/a.txt");
        workspace.registerFileSystemProvider("memfs", provider, options);
        const uri = (path: string) => Uri.parse(`memfs:${path}`) as unknown as vscode.Uri;
        await Promise.resolve(workspace.fs.copy(uri("/a.txt"), uri("/A.txt"))).catch(() => undefined);
        expect(provider.read("/A.txt")).toBe(copied);
    });
});
