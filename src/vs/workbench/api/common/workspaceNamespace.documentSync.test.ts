import { describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { DocumentRegistry, DocumentSyncTracker } from "./extHostDocuments.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import { ExtensionOwner, type IVscodeHostContext } from "./vscodeHostContext.ts";
import { TextDocumentChangeReason, Uri } from "./vscodeTypes.ts";
import { WorkspaceConfigStore } from "./workspaceConfigStore.ts";
import { createWorkspaceNamespace } from "./workspaceNamespace.ts";

function makeCtx() {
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
    return { stub, ctx, workspace: createWorkspaceNamespace(ctx) };
}

const URI = "file:///proj/main.ts";

function openParams(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { uri: URI, languageId: "typescript", version: 1, text: "const a = 1;\n", ...overrides };
}

describe("WorkspaceNamespace — document sync (editor.didOpen)", () => {
    it("puts the full text in the registry with an explicit version and fires onDidOpenTextDocument", () => {
        const { stub, ctx, workspace } = makeCtx();
        const opened: vscode.TextDocument[] = [];
        workspace.onDidOpenTextDocument((doc) => opened.push(doc));

        stub.fire("editor.didOpen", openParams());

        expect(opened).toHaveLength(1);
        expect(opened[0].uri.toString()).toBe(URI);
        expect(opened[0].getText()).toBe("const a = 1;\n");
        expect(opened[0].version).toBe(1);
        expect(opened[0].languageId).toBe("typescript");
        // Identity is stable: the event carries the same object as the registry.
        expect(ctx.registry.get(Uri.parse(URI))).toBe(opened[0] as unknown);
        expect(workspace.textDocuments).toHaveLength(1);
    });

    it("repeated didOpen of the same resource does not duplicate the event but updates the text", () => {
        const { stub, ctx, workspace } = makeCtx();
        const opened: vscode.TextDocument[] = [];
        workspace.onDidOpenTextDocument((doc) => opened.push(doc));

        stub.fire("editor.didOpen", openParams());
        stub.fire("editor.didOpen", openParams({ version: 5, text: "fresh" }));

        expect(opened).toHaveLength(1);
        const doc = ctx.registry.get(Uri.parse(URI));
        expect(doc?.getText()).toBe("fresh");
        expect(doc?.version).toBe(5);
    });

    it("invalid params are dropped without an event", () => {
        const { stub, workspace } = makeCtx();
        const opened: vscode.TextDocument[] = [];
        workspace.onDidOpenTextDocument((doc) => opened.push(doc));

        stub.fire("editor.didOpen", null);
        stub.fire("editor.didOpen", openParams({ uri: "" }));
        stub.fire("editor.didOpen", openParams({ languageId: 42 }));
        stub.fire("editor.didOpen", openParams({ version: "1" }));
        stub.fire("editor.didOpen", openParams({ text: null }));

        expect(opened).toHaveLength(0);
        expect(workspace.textDocuments).toHaveLength(0);
    });

    it("isDirty from the snapshot reaches the document", () => {
        const { stub, ctx } = makeCtx();
        stub.fire("editor.didOpen", openParams({ isDirty: true }));
        expect(ctx.registry.get(Uri.parse(URI))?.isDirty).toBe(true);
    });
});

describe("WorkspaceNamespace — document sync (editor.didChange)", () => {
    it("[api:TextDocumentChangeEvent.reason] [api:TextDocumentChangeReason.Undo] [api:TextDocumentChangeReason.Redo] reason follows the origin of the batch", () => {
        const { stub, workspace } = makeCtx();
        const reasons: (vscode.TextDocumentChangeReason | undefined)[] = [];
        workspace.onDidChangeTextDocument((e) => reasons.push(e.reason));
        stub.fire("editor.didOpen", openParams({ text: "ab" }));

        const insert = { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, text: "x" };
        const remove = { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, text: "" };
        stub.fire("editor.didChange", { uri: URI, version: 2, changes: [insert] });
        stub.fire("editor.didChange", { uri: URI, version: 3, changes: [remove], isUndoing: true });
        stub.fire("editor.didChange", { uri: URI, version: 4, changes: [insert], isRedoing: true });

        expect(reasons).toEqual([undefined, TextDocumentChangeReason.Undo, TextDocumentChangeReason.Redo]);
    });

    it("fires onDidChangeTextDocument with one full-range edit of the old text", () => {
        const { stub, workspace } = makeCtx();
        const changes: vscode.TextDocumentChangeEvent[] = [];
        workspace.onDidChangeTextDocument((e) => changes.push(e));

        stub.fire("editor.didOpen", openParams({ text: "ab\ncd" }));
        stub.fire("editor.didChange", openParams({ version: 2, text: "xyz" }));

        expect(changes).toHaveLength(1);
        const event = changes[0];
        expect(event.document.getText()).toBe("xyz");
        expect(event.document.version).toBe(2);
        expect(event.reason).toBeUndefined();
        expect(event.contentChanges).toHaveLength(1);
        const change = event.contentChanges[0];
        // The range covers the WHOLE old text ("ab\ncd" — 2 lines).
        expect(change.range.start.line).toBe(0);
        expect(change.range.start.character).toBe(0);
        expect(change.range.end.line).toBe(1);
        expect(change.range.end.character).toBe(2);
        expect(change.rangeOffset).toBe(0);
        expect(change.rangeLength).toBe(5);
        expect(change.text).toBe("xyz");
    });

    it("model batch edits apply to the mirror and reach extensions as real contentChanges", () => {
        const { stub, workspace } = makeCtx();
        stub.fire("editor.didOpen", openParams());
        const events: vscode.TextDocumentChangeEvent[] = [];
        workspace.onDidChangeTextDocument((e) => events.push(e));

        stub.fire("editor.didChange", {
            uri: URI,
            version: 5,
            changes: [{ range: { start: { line: 0, character: 6 }, end: { line: 0, character: 7 } }, text: "b" }],
            isDirty: true,
        });

        expect(events).toHaveLength(1);
        expect(events[0].document.getText()).toBe("const b = 1;\n");
        expect(events[0].document.version).toBe(5);
        expect(events[0].document.isDirty).toBe(true);
        expect(events[0].contentChanges).toMatchObject([{ rangeOffset: 6, rangeLength: 1, text: "b" }]);
    });

    it("didChange of an unknown resource is an open: didOpen with the full text, not an edit", () => {
        // An LSP client must send didOpen to the server before any didChange —
        // the server silently drops a change event for an unannounced document.
        const { stub, workspace } = makeCtx();
        const opens: vscode.TextDocument[] = [];
        const changes: vscode.TextDocumentChangeEvent[] = [];
        workspace.onDidOpenTextDocument((doc) => opens.push(doc));
        workspace.onDidChangeTextDocument((e) => changes.push(e));

        stub.fire("editor.didChange", openParams({ version: 3, text: "new" }));

        expect(changes).toHaveLength(0);
        expect(opens).toHaveLength(1);
        expect(opens[0].getText()).toBe("new");
        expect(opens[0].version).toBe(3);
    });

    it("repeated didOpen with changed text is a didChange, not a second didOpen", () => {
        const { stub, workspace } = makeCtx();
        const opens: vscode.TextDocument[] = [];
        const changes: vscode.TextDocumentChangeEvent[] = [];
        workspace.onDidOpenTextDocument((doc) => opens.push(doc));
        workspace.onDidChangeTextDocument((e) => changes.push(e));

        stub.fire("editor.didOpen", openParams({ version: 1, text: "old" }));
        stub.fire("editor.didOpen", openParams({ version: 2, text: "new!" }));

        expect(opens).toHaveLength(1);
        expect(changes).toHaveLength(1);
        expect(changes[0].contentChanges[0].rangeLength).toBe(3);
        expect(changes[0].document.getText()).toBe("new!");
    });

    it("invalid params are dropped without an event", () => {
        const { stub, workspace } = makeCtx();
        const changes: vscode.TextDocumentChangeEvent[] = [];
        workspace.onDidChangeTextDocument((e) => changes.push(e));

        stub.fire("editor.didChange", "junk");

        expect(changes).toHaveLength(0);
    });
});

describe("WorkspaceNamespace — document sync (editor.didClose)", () => {
    it("closing an open document fires onDidCloseTextDocument and sets isClosed", () => {
        const { stub, ctx, workspace } = makeCtx();
        const closed: vscode.TextDocument[] = [];
        workspace.onDidCloseTextDocument((doc) => closed.push(doc));

        stub.fire("editor.didOpen", openParams());
        stub.fire("editor.didClose", { uri: URI });

        expect(closed).toHaveLength(1);
        expect(closed[0].isClosed).toBe(true);
        // The document stays in the registry — extensions may keep a reference.
        expect(ctx.registry.get(Uri.parse(URI)) === (closed[0] as unknown)).toBe(true);
    });

    it("invalid uri and unopened resource are ignored without an event", () => {
        const { stub, workspace } = makeCtx();
        const closed: vscode.TextDocument[] = [];
        workspace.onDidCloseTextDocument((doc) => closed.push(doc));

        stub.fire("editor.didClose", {});
        stub.fire("editor.didClose", { uri: 42 });
        stub.fire("editor.didClose", { uri: "" });
        stub.fire("editor.didClose", { uri: "file:///never-opened.ts" });

        expect(closed).toHaveLength(0);
    });

    it("after didClose, reopening fires didOpen again (LSP contract)", () => {
        const { stub, workspace } = makeCtx();
        const opened: vscode.TextDocument[] = [];
        workspace.onDidOpenTextDocument((doc) => opened.push(doc));

        stub.fire("editor.didOpen", openParams());
        stub.fire("editor.didClose", { uri: URI });
        stub.fire("editor.didOpen", openParams({ version: 2 }));

        expect(opened).toHaveLength(2);
        expect(opened[1].isClosed).toBe(false);
    });
});

describe("WorkspaceNamespace — document sync listeners", () => {
    // The host syncs every document regardless of listeners: skipping one would corrupt the mirror.
    it("subscribing and unsubscribing sends no updateSubscriptions", () => {
        const { stub, workspace } = makeCtx();

        workspace.onDidOpenTextDocument(() => undefined).dispose();
        workspace.onDidChangeTextDocument(() => undefined).dispose();

        expect(stub.notifies.filter((n) => n.method === "workspace.updateSubscriptions")).toEqual([]);
    });

    it("an unsubscribed listener receives no events", () => {
        const { stub, workspace } = makeCtx();
        const opened: vscode.TextDocument[] = [];
        const sub = workspace.onDidOpenTextDocument((doc) => opened.push(doc));
        sub.dispose();

        stub.fire("editor.didOpen", openParams());

        expect(opened).toHaveLength(0);
    });

    it("the subscription is pushed into the given disposables array and disposing it unsubscribes", () => {
        const { stub, workspace } = makeCtx();
        const opened: vscode.TextDocument[] = [];
        const disposables: vscode.Disposable[] = [];
        workspace.onDidOpenTextDocument((doc) => opened.push(doc), undefined, disposables);
        expect(disposables).toHaveLength(1);

        disposables[0].dispose();
        stub.fire("editor.didOpen", openParams());

        expect(opened).toHaveLength(0);
    });
});

describe("WorkspaceNamespace — editor.didChangeDocumentState", () => {
    const STATE = { uri: URI, version: 2, isDirty: true, eol: 2 };

    it("a valid state reaches the document and fires onDidChangeTextDocument with no content changes", () => {
        const { stub, ctx, workspace } = makeCtx();
        const events: vscode.TextDocumentChangeEvent[] = [];
        workspace.onDidChangeTextDocument((event) => events.push(event));
        stub.fire("editor.didOpen", openParams({ text: "a\nb", eol: 1 }));

        stub.fire("editor.didChangeDocumentState", STATE);

        const doc = ctx.registry.get(Uri.parse(URI));
        expect(doc?.version).toBe(2);
        expect(doc?.isDirty).toBe(true);
        expect(doc?.getText()).toBe("a\r\nb");
        expect(events.map((event) => event.contentChanges)).toEqual([[]]);
    });

    it.each([1, 2])("the line ending %s passes", (eol) => {
        const { stub, ctx } = makeCtx();
        const changeState = vi.spyOn(ctx.documentSync, "changeState");
        stub.fire("editor.didChangeDocumentState", { ...STATE, eol });
        expect(changeState).toHaveBeenCalledExactlyOnceWith({ ...STATE, eol });
    });

    it.each([
        ["uri", { ...STATE, uri: 1 }],
        ["isDirty", { ...STATE, isDirty: "yes" }],
        ["version", { ...STATE, version: "2" }],
        ["line ending", { ...STATE, eol: 3 }],
    ])("junk in the %s is dropped", (_name, params) => {
        const { stub, ctx } = makeCtx();
        const changeState = vi.spyOn(ctx.documentSync, "changeState");
        stub.fire("editor.didChangeDocumentState", params);
        expect(changeState).not.toHaveBeenCalled();
    });
});

describe("WorkspaceNamespace — openTextDocument and the live model", () => {
    const FILE = Uri.parse(URI);

    it("an open document is returned at once", async () => {
        const { stub, ctx, workspace } = makeCtx();
        stub.fire("editor.didOpen", openParams());
        await expect(workspace.openTextDocument(FILE as never)).resolves.toBe(ctx.registry.get(FILE));
        expect(stub.requests).toEqual([]);
    });

    it("the host opens the model, and its document is what the extension gets", async () => {
        const { stub, ctx, workspace } = makeCtx();
        stub.responder = (method) => {
            if (method === "workspace.openTextDocument") stub.fire("editor.didOpen", openParams());
            return { uri: URI };
        };
        await expect(workspace.openTextDocument(FILE as never)).resolves.toBe(ctx.registry.get(FILE));
        expect(stub.requests).toEqual([{ method: "workspace.openTextDocument", params: { uri: URI } }]);
    });

    it("a document closed earlier isn't open: the host is asked again", async () => {
        const { stub, ctx, workspace } = makeCtx();
        stub.fire("editor.didOpen", openParams());
        stub.fire("editor.didClose", { uri: URI });
        const closed = ctx.registry.get(FILE);
        stub.responder = (method) => {
            if (method === "workspace.openTextDocument") stub.fire("editor.didOpen", openParams({ text: "fresh" }));
            return { uri: URI };
        };

        const doc = await workspace.openTextDocument(FILE as never);

        expect(stub.requests.map((request) => request.method)).toEqual(["workspace.openTextDocument"]);
        expect(doc.isClosed).toBe(false);
        expect(doc.getText()).toBe("fresh");
        expect(closed).toBeDefined();
    });

    it("a model the host didn't open or that closed again: the file is read from disk", async () => {
        const { stub, ctx, workspace } = makeCtx();
        const readFile = vi.spyOn(ctx.disk, "readFile").mockResolvedValue(Buffer.from("from disk"));
        stub.fire("editor.didOpen", openParams());
        stub.fire("editor.didClose", { uri: URI });

        const doc = await workspace.openTextDocument(FILE as never);

        expect(readFile).toHaveBeenCalledOnce();
        expect(doc.getText()).toBe("from disk");
    });

    it("a model above the sync limit with an explicit encoding: the disk read decodes in it", async () => {
        const { stub, ctx, workspace } = makeCtx();
        vi.spyOn(ctx.disk, "readFile").mockResolvedValue(Buffer.from([0x48, 0xf6]));

        const doc = await workspace.openTextDocument(FILE as never, { encoding: "cp1252" });

        expect(stub.requests[0]).toEqual({
            method: "workspace.openTextDocument",
            params: { uri: URI, encoding: "cp1252" },
        });
        expect(doc.getText()).toBe("H\u00f6"); // "H" + o-umlaut
        expect(doc.encoding).toBe("cp1252");
    });
});

describe("WorkspaceNamespace — openTextDocument with an encoding", () => {
    const FILE = Uri.parse(URI);

    /**
     * The host rereads the model in the asked encoding: the state goes out before the reply. Asynchronously, as
     * over the real channel: a request made meanwhile finds no open document yet.
     */
    function reopenOnHost(stub: ReturnType<typeof makeCtx>["stub"]): void {
        stub.responder = async (method, params) => {
            if (method !== "workspace.openTextDocument") return null;
            await new Promise((resolve) => setTimeout(resolve, 0));
            const { encoding } = params as { encoding?: string };
            stub.fire("editor.didOpen", openParams());
            if (encoding !== undefined) {
                stub.fire("editor.didChangeDocumentState", { uri: URI, version: 2, isDirty: false, eol: 1, encoding });
            }
            return { uri: URI };
        };
    }

    it("[api:workspace.openTextDocument] [api:TextDocument.encoding] another encoding goes to the host and changes the same document", async () => {
        const { stub, workspace } = makeCtx();
        reopenOnHost(stub);
        const first = await workspace.openTextDocument(FILE as never, { encoding: "cp1252" });
        expect(first.encoding).toBe("cp1252");
        const changed: string[] = [];
        workspace.onDidChangeTextDocument((event) => changed.push(event.document.uri.toString()));

        const second = await workspace.openTextDocument(FILE as never, { encoding: "utf16le" });

        expect(second).toBe(first);
        expect(second.encoding).toBe("utf16le");
        expect(changed).toEqual([URI]);
        expect(stub.requests.map((request) => request.params)).toEqual([
            { uri: URI, encoding: "cp1252" },
            { uri: URI, encoding: "utf16le" },
        ]);
    });

    it("the same encoding, or none, returns the open document without a request", async () => {
        const { stub, workspace } = makeCtx();
        reopenOnHost(stub);
        const doc = await workspace.openTextDocument(FILE as never, { encoding: "cp1252" });

        await expect(workspace.openTextDocument(FILE as never, { encoding: "cp1252" })).resolves.toBe(doc);
        await expect(workspace.openTextDocument(FILE as never)).resolves.toBe(doc);
        expect(stub.requests).toHaveLength(1);
    });

    it("concurrent requests share one load; one with another encoding follows it", async () => {
        const { stub, workspace } = makeCtx();
        reopenOnHost(stub);

        const [plain, again, encoded] = await Promise.all([
            workspace.openTextDocument(FILE as never),
            workspace.openTextDocument(FILE as never),
            workspace.openTextDocument(FILE as never, { encoding: "cp1252" }),
        ]);

        expect(plain).toBe(encoded);
        expect(again).toBe(encoded);
        expect(encoded.encoding).toBe("cp1252");
        expect(stub.requests.map((request) => request.params)).toEqual([
            { uri: URI },
            { uri: URI, encoding: "cp1252" },
        ]);
    });

    it("a load in flight with the encoding asked for is enough", async () => {
        const { stub, workspace } = makeCtx();
        reopenOnHost(stub);

        const [first, second] = await Promise.all([
            workspace.openTextDocument(FILE as never, { encoding: "cp1252" }),
            workspace.openTextDocument(FILE as never, { encoding: "cp1252" }),
        ]);

        expect(second).toBe(first);
        expect(stub.requests).toHaveLength(1);
    });

    it("the host's refusal of a dirty document reaches the extension, and the next request goes out again", async () => {
        const { stub, workspace } = makeCtx();
        stub.fire("editor.didOpen", openParams({ isDirty: true }));
        stub.responder = () => {
            throw new Error("Cannot re-open a dirty text document with different encoding. Save it first.");
        };

        await expect(workspace.openTextDocument(FILE as never, { encoding: "cp1252" })).rejects.toThrow(
            "Cannot re-open a dirty text document with different encoding. Save it first.",
        );
        await expect(workspace.openTextDocument(FILE as never, { encoding: "cp1252" })).rejects.toThrow(
            "Save it first",
        );
        expect(stub.requests).toHaveLength(2);
    });

    it("textDocuments has no closed documents", () => {
        const { stub, workspace } = makeCtx();
        stub.fire("editor.didOpen", openParams());
        stub.fire("editor.didOpen", openParams({ uri: "file:///proj/other.ts" }));
        stub.fire("editor.didClose", { uri: URI });
        expect(workspace.textDocuments.map((document) => document.uri.toString())).toEqual(["file:///proj/other.ts"]);
    });
});

describe("WorkspaceNamespace — rootPath", () => {
    it("is the first folder's path, and nothing without folders", () => {
        const { stub, workspace: full } = makeCtx();
        const workspace = full as unknown as { readonly rootPath: string | undefined };
        expect(workspace.rootPath).toBeUndefined();
        stub.fire("workspace.initialize", {
            configuration: { defaults: {}, user: {} },
            workspaceFolders: [{ uri: "file:///repo", name: "repo", index: 0 }],
        });
        expect(workspace.rootPath).toBe(Uri.file("/repo").fsPath);
    });
});

describe("WorkspaceNamespace — openTextDocument after a close", () => {
    it("a file system provider's resource reopens as a new document; the extension's old one stays closed", async () => {
        const { stub, workspace } = makeCtx();
        workspace.registerFileSystemProvider("memfs", {
            onDidChangeFile: () => ({ dispose: () => undefined }),
        } as unknown as vscode.FileSystemProvider);
        const uri = "memfs:/a.txt";
        stub.fire("editor.didOpen", openParams({ uri }));
        const old = workspace.textDocuments[0];
        stub.fire("editor.didClose", { uri });
        // The main side opens the resource again before it answers.
        stub.responder = (method) => {
            if (method !== "workspace.openTextDocument") return undefined;
            stub.fire("editor.didOpen", openParams({ uri, version: 2 }));
            return { uri };
        };

        const reopened = await workspace.openTextDocument(Uri.parse(uri) as unknown as vscode.Uri);

        expect(reopened).not.toBe(old);
        expect(reopened.isClosed).toBe(false);
        expect(old.isClosed).toBe(true);
    });
});

describe("WorkspaceNamespace — openTextDocument of a scheme nobody provides yet (onFileSystem: activation)", () => {
    const memfs = (readFile: (uri: vscode.Uri) => Uint8Array): vscode.FileSystemProvider =>
        ({ onDidChangeFile: () => ({ dispose: () => undefined }), readFile }) as unknown as vscode.FileSystemProvider;

    it("asks the main side once and returns the live document it opened after the activation", async () => {
        const { stub, workspace } = makeCtx();
        const uri = "memfs:/a.txt";
        stub.responder = (method) => {
            if (method !== "workspace.openTextDocument") return undefined;
            // The activated extension registers its provider, the main side opens the resource before it answers.
            workspace.registerFileSystemProvider(
                "memfs",
                memfs(() => new Uint8Array()),
            );
            stub.fire("editor.didOpen", openParams({ uri, text: "from A\n" }));
            return { uri };
        };

        const document = await workspace.openTextDocument(Uri.parse(uri) as unknown as vscode.Uri);

        expect(document.getText()).toBe("from A\n");
        expect(workspace.textDocuments).toContain(document);
        expect(stub.requests.filter((r) => r.method === "workspace.openTextDocument")).toEqual([
            { method: "workspace.openTextDocument", params: { uri } },
        ]);
    });

    it("above the sync limit (no live document) the provider registered by the activation reads it", async () => {
        const { stub, workspace } = makeCtx();
        let activated = false;
        stub.responder = (method) => {
            if (method !== "workspace.openTextDocument") return undefined;
            if (!activated)
                workspace.registerFileSystemProvider(
                    "memfs",
                    memfs(() => new TextEncoder().encode("big\n")),
                );
            activated = true;
            return null;
        };

        const document = await workspace.openTextDocument(Uri.parse("memfs:/big.txt") as unknown as vscode.Uri);

        expect(document.getText()).toBe("big\n");
    });

    it("a content provider registered by the activation gives a virtual document", async () => {
        const { stub, workspace } = makeCtx();
        stub.responder = (method) => {
            if (method !== "workspace.openTextDocument") return undefined;
            workspace.registerTextDocumentContentProvider("virt", { provideTextDocumentContent: () => "virtual\n" });
            return null;
        };

        const document = await workspace.openTextDocument(Uri.parse("virt:/v.txt") as unknown as vscode.Uri);

        expect(document.getText()).toBe("virtual\n");
    });

    it("still no provider after the activation: Unavailable", async () => {
        const { stub, workspace } = makeCtx();
        stub.responder = () => null;

        await expect(
            workspace.openTextDocument(Uri.parse("nothing:/x.txt") as unknown as vscode.Uri),
        ).rejects.toMatchObject({ code: "Unavailable" });
    });
});
