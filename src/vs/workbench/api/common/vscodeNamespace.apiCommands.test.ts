import { describe, expect, it } from "vitest";

import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { makeStubRpc } from "./testStubRpc.ts";
import { buildVscodeNamespace } from "./vscodeNamespace.ts";
import { Uri } from "./vscodeTypes.ts";

describe("vscode.commands: editor.action.insertSnippet", () => {
    it("[api:commands.executeCommand] is the core's command: the arguments go to it as they are", async () => {
        const stub = makeStubRpc();
        const { namespace } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk());
        const args = { langId: "typescript", name: "For Loop" };

        await namespace.commands.executeCommand("editor.action.insertSnippet", args);

        expect(stub.requests).toEqual([
            { method: "commands.executeCommand", params: { id: "editor.action.insertSnippet", args: [args] } },
        ]);
    });
});

describe("vscode.commands: built-in vscode.open", () => {
    it("file Uri with a column requests editor.showTextDocument, not commands.executeCommand", async () => {
        const stub = makeStubRpc();
        const { namespace } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk());

        await namespace.commands.executeCommand("vscode.open", Uri.file("/ws/greet_test.go"), 2);

        expect(stub.requests).toEqual([
            { method: "editor.showTextDocument", params: { uri: "file:///ws/greet_test.go", viewColumn: 2 } },
        ]);
    });

    it("[api:window.showTextDocument] the public show of a missing file rejects from opening it, unlike vscode.open", async () => {
        const stub = makeStubRpc();
        const { namespace } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk());

        await expect(namespace.window.showTextDocument(Uri.file("/ws/greet_test.go"))).rejects.toThrow("ENOENT");

        expect(stub.requests.map((request) => request.method)).not.toContain("editor.showTextDocument");
    });

    it("https link requests env.openExternal", async () => {
        const stub = makeStubRpc();
        stub.responder = () => ({ opened: true });
        const { namespace } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk());

        await namespace.commands.executeCommand("vscode.open", "https://github.com/golang/tools");

        expect(stub.requests).toEqual([
            { method: "env.openExternal", params: { uri: "https://github.com/golang/tools" } },
        ]);
    });
});

describe("vscode.commands: built-in vscode.diff", () => {
    it("[api:commands.executeCommand] Uris go to the core's vscode.diff, bad arguments reject without a request", async () => {
        const stub = makeStubRpc();
        const { namespace } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk());
        const left = Uri.parse("sc:a");
        const right = Uri.parse("sc:b");

        await expect(namespace.commands.executeCommand("vscode.diff")).rejects.toThrow(
            "Invalid argument 'left' when running 'vscode.diff'",
        );
        await expect(namespace.commands.executeCommand("vscode.diff", 1, 2, 3)).rejects.toThrow(
            "Invalid argument 'left' when running 'vscode.diff'",
        );
        await expect(namespace.commands.executeCommand("vscode.diff", left, right, "DIFF")).resolves.toBeUndefined();

        expect(stub.requests).toEqual([
            { method: "commands.executeCommand", params: { id: "vscode.diff", args: [left, right, "DIFF"] } },
        ]);
    });
});
