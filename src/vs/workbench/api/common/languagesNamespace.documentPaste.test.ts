import { afterEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { CancellationTokenSource, type ICancellationToken } from "../../../base/common/cancellation.ts";
import { createRange } from "../../../editor/common/core/iRange.ts";
import type { DataTransferEntries } from "../../../editor/common/languages/iDocumentPasteEditSource.ts";
import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { DocumentRegistry, DocumentSyncTracker } from "./extHostDocuments.ts";
import { createLanguagesNamespace } from "./languagesNamespace.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import { ExtensionOwner, type IVscodeHostContext } from "./vscodeHostContext.ts";
import {
    DataTransferItem,
    DocumentDropOrPasteEditKind,
    DocumentPasteEdit,
    DocumentPasteTriggerKind,
    Range,
    SnippetString,
    Uri,
    WorkspaceEdit,
} from "./vscodeTypes.ts";
import type { IWireDocumentPasteEditList } from "./wireTypes.ts";
import { WorkspaceConfigStore } from "./workspaceConfigStore.ts";

const URI = "file:///proj/main.txt";
const KIND = DocumentDropOrPasteEditKind.Empty.append("upper") as vscode.DocumentDropOrPasteEditKind;
const PLAIN: vscode.DocumentPasteProviderMetadata = { providedPasteEditKinds: [KIND], pasteMimeTypes: ["text/plain"] };

const REQUEST = {
    handle: 0,
    uri: URI,
    languageId: "plaintext",
    version: 1,
    ranges: [createRange(0, 0, 0, 5)],
    dataTransfer: [["text/plain", "abc"]],
    triggerKind: 0,
};

function setup() {
    const stub = makeStubRpc();
    const registry = new DocumentRegistry();
    const ctx: IVscodeHostContext = {
        rpc: stub.rpc,
        registry,
        documentSync: new DocumentSyncTracker(registry, () => undefined),
        configStore: new WorkspaceConfigStore(),
        disk: createNodeExtHostDisk(),
        owner: new ExtensionOwner(),
    };
    ctx.documentSync.open({ uri: URI, languageId: "plaintext", version: 1, text: "hello" });
    const { languages } = createLanguagesNamespace(ctx);
    const provide = (overrides: Record<string, unknown> = {}) =>
        stub.callRequest("languages.provideDocumentPasteEdits", {
            ...REQUEST,
            ...overrides,
        }) as Promise<IWireDocumentPasteEditList | null>;
    const prepare = (overrides: Record<string, unknown> = {}, token?: ICancellationToken) => {
        const { dataTransfer: _, ...copy } = REQUEST;
        return stub.callRequest(
            "languages.prepareDocumentPaste",
            { ...copy, ...overrides },
            token,
        ) as Promise<DataTransferEntries | null>;
    };
    const resolve = (cacheId: readonly [number, number], handle = 0) =>
        stub.callRequest("languages.resolveDocumentPasteEdit", { handle, cacheId });
    return { stub, languages, prepare, provide, resolve };
}

afterEach(() => {
    vi.restoreAllMocks();
});

function edit(insertText: string | vscode.SnippetString, title = "Upper"): DocumentPasteEdit {
    return new DocumentPasteEdit(insertText, title, KIND);
}

describe("LanguagesNamespace — registerDocumentPasteEditProvider", () => {
    it("[api:languages.registerDocumentPasteEditProvider] [api:DocumentPasteProviderMetadata.pasteMimeTypes] the registration carries the types and hasResolve; dispose removes it", () => {
        const { stub, languages } = setup();
        const provideDocumentPasteEdits = () => [];
        languages.registerDocumentPasteEditProvider("plaintext", { provideDocumentPasteEdits }, PLAIN).dispose();
        languages.registerDocumentPasteEditProvider(
            "plaintext",
            { provideDocumentPasteEdits, resolveDocumentPasteEdit: (it) => it },
            PLAIN,
        );
        const registration = { kind: "documentPasteEdit", selector: [{ language: "plaintext" }] };
        expect(stub.notifies).toMatchObject([
            { method: "languages.register", params: { ...registration, handle: 0, pasteMimeTypes: ["text/plain"] } },
            { method: "languages.unregister", params: { handle: 0 } },
            { method: "languages.register", params: { ...registration, handle: 1, hasResolve: true } },
        ]);
        expect(stub.notifies[0].params).not.toHaveProperty("hasResolve");
    });

    it("[api:DocumentPasteProviderMetadata.copyMimeTypes] go only with prepareDocumentPaste, an empty list without the metadata", () => {
        const { stub, languages } = setup();
        const metadata = { ...PLAIN, copyMimeTypes: ["application/x-demo"] };
        const prepareDocumentPaste = () => undefined;
        languages.registerDocumentPasteEditProvider("*", { prepareDocumentPaste }, metadata);
        languages.registerDocumentPasteEditProvider("*", { prepareDocumentPaste }, PLAIN);
        languages.registerDocumentPasteEditProvider("*", { provideDocumentPasteEdits: () => [] }, metadata);
        const [full, bare, none] = stub.notifies.map((n) => n.params);
        expect(full).toMatchObject({ copyMimeTypes: ["application/x-demo"] });
        expect(bare).toMatchObject({ copyMimeTypes: [] });
        expect(none).not.toHaveProperty("copyMimeTypes");
    });

    it("[api:DocumentPasteProviderMetadata.providedPasteEditKinds] go by their values; JavaScript may leave them out", () => {
        const { stub, languages } = setup();
        const provider = { provideDocumentPasteEdits: () => [] };
        languages.registerDocumentPasteEditProvider("*", provider, PLAIN);
        languages.registerDocumentPasteEditProvider("*", provider, { pasteMimeTypes: ["text/plain"] } as never);
        const [named, bare] = stub.notifies.map((n) => n.params);
        expect(named).toMatchObject({ providedPasteEditKinds: ["upper"] });
        expect(bare).toMatchObject({ providedPasteEditKinds: undefined });
    });

    it("a provider of copies only, or without paste types, is never asked", () => {
        const { stub, languages } = setup();
        languages.registerDocumentPasteEditProvider("*", { prepareDocumentPaste: () => undefined }, PLAIN);
        languages.registerDocumentPasteEditProvider(
            "*",
            { provideDocumentPasteEdits: () => [] },
            { providedPasteEditKinds: [] },
        );
        expect(stub.notifies.map((n) => (n.params as { pasteMimeTypes: unknown }).pasteMimeTypes)).toEqual([[], []]);
    });
});

describe("LanguagesNamespace — languages.provideDocumentPasteEdits", () => {
    it("[api:DocumentPasteEditProvider.provideDocumentPasteEdits] [api:DocumentPasteEditContext.triggerKind] the document, ranges, items and an automatic context", async () => {
        const { languages, provide } = setup();
        const provideDocumentPasteEdits = vi.fn<
            NonNullable<vscode.DocumentPasteEditProvider["provideDocumentPasteEdits"]>
        >(() => [edit("ABC")]);
        languages.registerDocumentPasteEditProvider("plaintext", { provideDocumentPasteEdits }, PLAIN);

        expect(await provide()).toEqual({
            cacheId: expect.any(Number) as number,
            edits: [{ index: 0, title: "Upper", kind: "upper", yieldTo: [], insertText: "ABC" }],
        });

        const [document, ranges, dataTransfer, context] = provideDocumentPasteEdits.mock.calls[0];
        expect(document.getText(ranges[0])).toBe("hello");
        await expect(dataTransfer.get("Text/Plain")?.asString()).resolves.toBe("abc");
        expect(context).toEqual({ only: undefined, triggerKind: DocumentPasteTriggerKind.Automatic });
    });

    it("[api:DocumentPasteTriggerKind.PasteAs] [api:DocumentPasteEditContext.only] Paste As comes with the kind asked for", async () => {
        const { languages, provide } = setup();
        const provideDocumentPasteEdits = vi.fn<
            NonNullable<vscode.DocumentPasteEditProvider["provideDocumentPasteEdits"]>
        >(() => [edit("ABC")]);
        languages.registerDocumentPasteEditProvider("plaintext", { provideDocumentPasteEdits }, PLAIN);
        await provide({ triggerKind: 1, only: "upper" });
        const { only, triggerKind } = provideDocumentPasteEdits.mock.calls[0][3];
        expect(triggerKind).toBe(DocumentPasteTriggerKind.PasteAs);
        expect(only).toBeInstanceOf(DocumentDropOrPasteEditKind);
        expect(only?.contains(KIND)).toBe(true);
    });

    it("[api:DocumentPasteEdit.additionalEdit] [api:DocumentPasteEdit.yieldTo] a snippet, an additional edit and the kinds; broken edits are dropped", async () => {
        const { languages, provide } = setup();
        const full = edit(new SnippetString("${1:x}") as vscode.SnippetString);
        const additional = new WorkspaceEdit();
        additional.insert(Uri.parse("file:///proj/b.txt") as never, new Range(0, 0, 0, 0).start as never, "x");
        full.additionalEdit = additional as unknown as vscode.WorkspaceEdit;
        full.yieldTo = [KIND];
        const bare = { insertText: "y", title: 7 };
        const broken = edit("half");
        const nowhere = new WorkspaceEdit();
        nowhere.replace(Uri.parse("file:///proj/b.txt") as never, { start: null } as never, "x");
        broken.additionalEdit = nowhere as unknown as vscode.WorkspaceEdit;
        languages.registerDocumentPasteEditProvider(
            "plaintext",
            { provideDocumentPasteEdits: () => [null, undefined, { insertText: 7 }, broken, full, bare] as never },
            PLAIN,
        );
        expect((await provide())?.edits).toStrictEqual([
            {
                index: 4,
                title: "Upper",
                kind: "upper",
                yieldTo: ["upper"],
                insertText: { snippet: "${1:x}" },
                additionalEdit: [expect.objectContaining({ resource: "file:///proj/b.txt" })],
            },
            { index: 5, kind: "", yieldTo: [], insertText: "y" },
        ]);
    });

    it("no array, no usable edit, a throw, a stranger's handle or an unknown document is a plain paste", async () => {
        const { languages, provide } = setup();
        const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const register = (answer: () => unknown) =>
            languages.registerDocumentPasteEditProvider(
                "plaintext",
                { provideDocumentPasteEdits: () => answer() as never },
                PLAIN,
            );
        register(() => [edit("ABC")]);
        register(() => [edit("ABC")]);
        register(() => undefined);
        register(() => edit("not an array"));
        register(() => [{}]);
        languages.registerDocumentPasteEditProvider("plaintext", { prepareDocumentPaste: () => undefined }, PLAIN);
        register(() => {
            throw new Error("boom");
        });

        expect(await provide({ handle: 1 })).not.toBeNull();
        for (const handle of [2, 3, 4, 5, 99, undefined]) expect(await provide({ handle })).toBeNull();
        expect(await provide({ uri: "file:///nowhere" })).toBeNull();
        expect(errors).not.toHaveBeenCalled();

        expect(await provide({ handle: 6 })).toBeNull();
        expect(errors.mock.calls.flat().join(" ")).toContain("provideDocumentPasteEdits failed");
    });

    it("an answer to a cancelled request is dropped", async () => {
        const { stub, languages } = setup();
        const source = new CancellationTokenSource();
        languages.registerDocumentPasteEditProvider(
            "plaintext",
            {
                provideDocumentPasteEdits: () => {
                    source.cancel();
                    return [edit("ABC")];
                },
            },
            PLAIN,
        );
        expect(await stub.callRequest("languages.provideDocumentPasteEdits", REQUEST, source.token)).toBeNull();
    });
});

describe("LanguagesNamespace — languages.prepareDocumentPaste", () => {
    type Prepare = NonNullable<vscode.DocumentPasteEditProvider["prepareDocumentPaste"]>;
    const MIME = "application/x-demo";

    /** `pasted` — the items `provideDocumentPasteEdits` was given. */
    function register(languages: ReturnType<typeof setup>["languages"], prepareDocumentPaste: Prepare) {
        const pasted: vscode.DataTransfer[] = [];
        languages.registerDocumentPasteEditProvider(
            "plaintext",
            {
                prepareDocumentPaste,
                provideDocumentPasteEdits: (_document, _ranges, dataTransfer) => {
                    pasted.push(dataTransfer);
                    return [];
                },
            },
            PLAIN,
        );
        return pasted;
    }

    it("[api:DocumentPasteEditProvider.prepareDocumentPaste] [api:DataTransfer.set] [api:DataTransferItem.value] the paste gets the very item back, whatever its value", async () => {
        const { languages, prepare, provide } = setup();
        const item = new DataTransferItem({ from: URI });
        const seen = vi.fn<Prepare>((_document, _ranges, dataTransfer) => {
            dataTransfer.set("Application/X-Demo", item);
        });
        const pasted = register(languages, seen);

        const items = (await prepare()) ?? [];
        expect(items).toEqual([[MIME, JSON.stringify({ from: URI }), expect.any(String)]]);
        const [document, ranges, dataTransfer] = seen.mock.calls[0];
        expect(document.getText(ranges[0])).toBe("hello");
        expect([...dataTransfer]).toHaveLength(1);

        await provide({ dataTransfer: [["text/plain", "abc"], ...items] });
        expect(pasted[0].get(MIME)).toBe(item);
        expect(pasted[0].get("text/plain")?.value).toBe("abc");
    });

    it("an item of another provider comes as its string; so does one of an earlier copy", async () => {
        const { languages, prepare, provide } = setup();
        let value = 0;
        register(languages, (_document, _ranges, dataTransfer) => {
            dataTransfer.set(MIME, new DataTransferItem({ n: ++value }));
        });
        const other = register(languages, () => undefined);
        const first = (await prepare()) ?? [];
        await provide({ handle: 1, dataTransfer: first });
        expect(other[0].get(MIME)?.value).toBe('{"n":1}');

        const pasted = register(languages, (_document, _ranges, dataTransfer) => {
            dataTransfer.set(MIME, new DataTransferItem({ n: ++value }));
        });
        const earlier = (await prepare({ handle: 2 })) ?? [];
        const last = (await prepare({ handle: 2 })) ?? [];
        await provide({ handle: 2, dataTransfer: earlier });
        await provide({ handle: 2, dataTransfer: last });
        expect(pasted.map((it) => it.get(MIME)?.value as unknown)).toEqual(['{"n":2}', { n: 3 }]);
    });

    it("a cancelled copy answers nothing and leaves the items of the next one alone", async () => {
        const { languages, prepare, provide } = setup();
        const gate = Promise.withResolvers<undefined>();
        const pasted = register(languages, async (_document, ranges, dataTransfer) => {
            const slow = ranges.length === 0;
            if (slow) await gate.promise;
            dataTransfer.set(MIME, new DataTransferItem({ slow }));
        });
        const source = new CancellationTokenSource();
        const cancelled = prepare({ ranges: [] }, source.token);
        source.cancel();
        const items = await prepare();
        gate.resolve(undefined);
        expect(await cancelled).toBeNull();
        await provide({ dataTransfer: items });
        expect(pasted[0].get(MIME)?.value).toEqual({ slow: false });
    });

    it("a stranger's handle, an unknown document or a provider without the method is nothing; a throw is reported", async () => {
        const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { languages, prepare } = setup();
        languages.registerDocumentPasteEditProvider("*", { provideDocumentPasteEdits: () => [] }, PLAIN);
        languages.registerDocumentPasteEditProvider("*", { provideDocumentPasteEdits: () => [] }, PLAIN);
        for (const handle of [99, undefined]) expect(await prepare({ handle })).toBeNull();
        expect(await prepare({ uri: "file:///nowhere" })).toBeNull();
        expect(await prepare()).toEqual([]);
        expect(errors).not.toHaveBeenCalled();

        register(languages, () => {
            throw new Error("boom");
        });
        expect(await prepare({ handle: 2 })).toBeNull();
        expect(errors.mock.calls.flat().join(" ")).toContain("prepareDocumentPaste failed");
    });
});

describe("LanguagesNamespace — languages.resolveDocumentPasteEdit", () => {
    it("[api:DocumentPasteEditProvider.resolveDocumentPasteEdit] gets the original object until the list is released", async () => {
        const { stub, languages, provide, resolve } = setup();
        const original = edit("");
        const resolveDocumentPasteEdit = vi.fn((it: vscode.DocumentPasteEdit) => {
            it.insertText = "late";
            return undefined as never;
        });
        languages.registerDocumentPasteEditProvider(
            "plaintext",
            { provideDocumentPasteEdits: () => [original], resolveDocumentPasteEdit },
            PLAIN,
        );
        const cacheId = (await provide())?.cacheId ?? -1;

        // An answer of nothing: the edit changed in place counts, as upstream's `?? edit`.
        expect(await resolve([cacheId, 0])).toEqual({ insertText: "late" });
        expect(resolveDocumentPasteEdit.mock.calls[0][0]).toBe(original);
        expect(await resolve([cacheId, 5])).toBeNull();
        expect(await resolve([cacheId, 0], 9)).toBeNull();

        stub.fire("languages.releaseDocumentPasteEdits", { handle: 9, cacheId });
        stub.fire("languages.releaseDocumentPasteEdits", { handle: 0, cacheId });
        expect(await resolve([cacheId, 0])).toBeNull();
        expect(resolveDocumentPasteEdit).toHaveBeenCalledOnce();
    });

    it("without resolveDocumentPasteEdit the edit is as it was provided", async () => {
        const { languages, provide, resolve } = setup();
        languages.registerDocumentPasteEditProvider(
            "plaintext",
            { provideDocumentPasteEdits: () => [edit("x")] },
            PLAIN,
        );
        const cacheId = (await provide())?.cacheId ?? -1;
        expect(await resolve([cacheId, 0])).toEqual({ insertText: "x" });
    });

    it("the failure of the provider is reported and reaches the core", async () => {
        const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { languages, provide, resolve } = setup();
        languages.registerDocumentPasteEditProvider(
            "plaintext",
            {
                provideDocumentPasteEdits: () => [edit("x")],
                resolveDocumentPasteEdit: () => Promise.reject(new Error("boom")),
            },
            PLAIN,
        );
        const cacheId = (await provide())?.cacheId ?? -1;
        await expect(resolve([cacheId, 0])).rejects.toThrow("boom");
        expect(errors.mock.calls.flat().join(" ")).toContain("resolveDocumentPasteEdit failed");
    });
});
