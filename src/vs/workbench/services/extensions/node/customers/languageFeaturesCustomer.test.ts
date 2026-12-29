import { describe, expect, it, vi } from "vitest";

import { flushMicrotasks } from "../../../../../../TestUtils/timing.ts";
import {
    CancellationTokenNone,
    CancellationTokenSource,
    type ICancellationToken,
} from "../../../../../base/common/cancellation.ts";
import type { ILinkRequest } from "../../../../../editor/common/languages/iLinkSource.ts";
import type { ITextDocument } from "../../../../../editor/common/model/iTextDocument.ts";
import type { HostRpc } from "../../../../api/common/extHostProtocol.ts";
import { createInProcessChannelPair } from "../../../../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../../../../api/common/rpcEndpoint.ts";
import { DEFAULT_REQUEST_TIMEOUTS, type RequestTimeouts } from "../requestPolicy.ts";

import { LanguageFeaturesCustomer } from "./languageFeaturesCustomer.ts";

/** Each method has its own timeout: a mixed-up table key shows in the request options. */
const TIMEOUTS: RequestTimeouts = {
    ...DEFAULT_REQUEST_TIMEOUTS,
    "languages.resolveCompletionItem": 102,
    "languages.provideInlineCompletions": 103,
    "languages.provideFoldingRanges": 104,
    "languages.provideDocumentSymbols": 125,
    "languages.provideWorkspaceSymbols": 126,
    "languages.resolveWorkspaceSymbol": 127,
    "languages.provideHover": 106,
    "languages.provideSignatureHelp": 108,
    "languages.provideCodeActions": 110,
    "languages.applyCodeAction": 111,
    "languages.prepareRename": 112,
    "languages.provideRenameEdits": 113,
};
const HOVER = { handle: 1, kind: "hover", selector: [{ language: "typescript" }] };
const COMPLETION = { handle: 2, kind: "completion", selector: [], triggerCharacters: ["."] };

function setup() {
    const customer = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
    const changed = vi.fn();
    customer.onProvidersChanged(changed);
    const [a, b] = createInProcessChannelPair();
    const peer = new RpcEndpoint(b);
    const attached = customer.attach({ rpc: new RpcEndpoint(a), logger: undefined });
    return { customer, changed, peer, attached };
}

describe("LanguageFeaturesCustomer — spawn provider registry", () => {
    it("register and unregister change the set with an event; junk and a foreign handle — no event", async () => {
        const h = setup();
        h.peer.notify("languages.register", HOVER);
        h.peer.notify("languages.register", COMPLETION);
        h.peer.notify("languages.register", { handle: 3, kind: "nonsense", selector: [] });
        h.peer.notify("languages.register", null);
        await flushMicrotasks();
        expect(h.customer.getProviders()).toEqual([HOVER, COMPLETION]);
        expect(h.changed).toHaveBeenCalledTimes(2);

        h.peer.notify("languages.unregister", { handle: 1 });
        h.peer.notify("languages.unregister", { handle: 1 });
        h.peer.notify("languages.unregister", { handle: 99 });
        h.peer.notify("languages.unregister", null);
        await flushMicrotasks();
        expect(h.customer.getProviders()).toEqual([COMPLETION]);
        expect(h.changed).toHaveBeenCalledTimes(3);
    });

    it("spawn exit removes its providers with an event; an empty spawn exits silently", async () => {
        const h = setup();
        h.peer.notify("languages.register", HOVER);
        await flushMicrotasks();
        h.changed.mockClear();

        h.attached.dispose();
        expect(h.customer.getProviders()).toEqual([]);
        expect(h.changed).toHaveBeenCalledOnce();

        const empty = setup();
        empty.attached.dispose();
        expect(empty.changed).not.toHaveBeenCalled();
    });

    it("getProviders returns a snapshot, not the live collection", async () => {
        const h = setup();
        h.peer.notify("languages.register", HOVER);
        await flushMicrotasks();
        const snapshot = h.customer.getProviders();
        h.peer.notify("languages.register", COMPLETION);
        await flushMicrotasks();
        expect(snapshot).toEqual([HOVER]);
    });
});

function anyRequest(uri: string): never {
    return {
        uri,
        languageId: "typescript",
        versionId: 7,
        line: 2,
        character: 3,
        tabSize: 4,
        insertSpaces: true,
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
        triggerKind: 0,
    } as never;
}

interface IRequestCase {
    readonly name: string;
    readonly method: string;
    readonly call: (customer: LanguageFeaturesCustomer, uri: string) => Promise<unknown>;
    readonly empty: unknown;
}

const REQUEST_CASES: readonly IRequestCase[] = [
    {
        name: "completion",
        method: "languages.provideCompletionItems",
        call: (c, u) => c.provideCompletionItems(1, anyRequest(u)),
        empty: { items: [], isIncomplete: false },
    },
    {
        name: "inline completion",
        method: "languages.provideInlineCompletions",
        call: (c, u) => c.provideInlineCompletions(1, anyRequest(u)),
        empty: [],
    },
    {
        name: "folding",
        method: "languages.provideFoldingRanges",
        call: (c, u) => c.provideFoldingRanges(1, anyRequest(u)),
        empty: [],
    },
    {
        name: "definition",
        method: "languages.provideDefinition",
        call: (c, u) => c.provideDefinition(1, anyRequest(u)),
        empty: [],
    },
    {
        name: "implementation",
        method: "languages.provideImplementation",
        call: (c, u) => c.provideImplementation(1, anyRequest(u)),
        empty: [],
    },
    {
        name: "type definition",
        method: "languages.provideTypeDefinition",
        call: (c, u) => c.provideTypeDefinition(1, anyRequest(u)),
        empty: [],
    },
    {
        name: "declaration",
        method: "languages.provideDeclaration",
        call: (c, u) => c.provideDeclaration(1, anyRequest(u)),
        empty: [],
    },
    {
        name: "document symbols",
        method: "languages.provideDocumentSymbols",
        call: (c, u) => c.provideDocumentSymbols(1, anyRequest(u)),
        empty: [],
    },
    {
        name: "hover",
        method: "languages.provideHover",
        call: (c, u) => c.provideHover(1, anyRequest(u)),
        empty: undefined,
    },
    {
        name: "references",
        method: "languages.provideReferences",
        call: (c, u) => c.provideReferences(1, anyRequest(u)),
        empty: [],
    },
    {
        name: "signature help",
        method: "languages.provideSignatureHelp",
        call: (c, u) => c.provideSignatureHelp(1, anyRequest(u)),
        empty: null,
    },
    {
        name: "formatting",
        method: "languages.provideFormattingEdits",
        call: (c, u) => c.provideFormattingEdits(1, anyRequest(u)),
        empty: [],
    },
    {
        name: "code actions",
        method: "languages.provideCodeActions",
        call: (c, u) => c.provideCodeActions(1, anyRequest(u)),
        empty: [],
    },
    {
        name: "prepare rename",
        method: "languages.prepareRename",
        call: (c, u) => c.prepareRename(1, anyRequest(u)),
        empty: null,
    },
    {
        name: "rename",
        method: "languages.provideRenameEdits",
        call: (c, u) => c.provideRenameEdits(1, anyRequest(u), "renamed"),
        empty: { applied: false, error: "The document is not available to language extensions" },
    },
];

const EMPTY_WIRE: Readonly<Record<string, unknown>> = {
    "languages.provideCompletionItems": [],
    "languages.resolveCompletionItem": null,
    "languages.provideInlineCompletions": [],
    "languages.provideFoldingRanges": [],
    "languages.provideDefinition": [],
    "languages.provideImplementation": [],
    "languages.provideTypeDefinition": [],
    "languages.provideDeclaration": [],
    "languages.provideDocumentSymbols": [],
    "languages.provideHover": null,
    "languages.provideReferences": [],
    "languages.provideSignatureHelp": null,
    "languages.provideFormattingEdits": [],
    "languages.provideCodeActions": [],
    "languages.applyCodeAction": false,
    "languages.prepareRename": null,
    "languages.provideRenameEdits": { applied: false },
};

const SYNCED = "file:///synced.ts";
/** The customer reads no text: only the identity of the document goes over the wire. */
const LINK_REQ = { uri: SYNCED, languageId: "typescript", versionId: 7 } as ILinkRequest;
const UNSYNCED = "file:///unsynced.ts";

function setupWithSync() {
    const asked: string[] = [];
    const customer = new LanguageFeaturesCustomer(
        TIMEOUTS,
        (uri) => {
            asked.push(uri);
            return uri === SYNCED;
        },
        undefined,
    );
    const [a, b] = createInProcessChannelPair();
    const peer = new RpcEndpoint(b);
    const hostRpc: HostRpc = new RpcEndpoint(a);
    const sent = vi.spyOn(hostRpc, "request");
    customer.attach({ rpc: hostRpc, logger: undefined });
    const requested: { method: string; params: Record<string, unknown> }[] = [];
    for (const method of [
        ...REQUEST_CASES.map((c) => c.method),
        "languages.resolveCompletionItem",
        "languages.applyCodeAction",
    ]) {
        peer.handleRequest(method, (params) => {
            requested.push({ method, params: params as Record<string, unknown> });
            return EMPTY_WIRE[method];
        });
    }
    return { customer, requested, asked, sent };
}

// No it.each: the mutation runner may not find parameterized names by the name filter.
describe("LanguageFeaturesCustomer — requests only for synced documents", () => {
    it("document not synced: empty reply of every kind without RPC", async () => {
        const h = setupWithSync();
        for (const c of REQUEST_CASES) {
            await expect(c.call(h.customer, UNSYNCED), c.name).resolves.toEqual(c.empty);
        }
        expect(h.requested).toEqual([]);
        expect(h.asked).toEqual(REQUEST_CASES.map(() => UNSYNCED));
    });

    it("synced document: the request carries version from versionId and no text", async () => {
        const h = setupWithSync();
        for (const c of REQUEST_CASES) await c.call(h.customer, SYNCED);
        expect(h.requested.map((r) => r.method)).toEqual(REQUEST_CASES.map((c) => c.method));
        for (const { method, params } of h.requested) {
            expect(params, method).toMatchObject({ uri: SYNCED, version: 7 });
            expect(params, method).not.toHaveProperty("text");
        }
    });

    it("document, position and provider addressing go over the wire in wire form", async () => {
        const h = setupWithSync();
        for (const c of REQUEST_CASES) await c.call(h.customer, SYNCED);
        const batched = new Set([
            "languages.provideCompletionItems",
            "languages.provideInlineCompletions",
            "languages.provideFoldingRanges",
        ]);
        const positionless = new Set([
            "languages.provideFoldingRanges",
            "languages.provideDocumentSymbols",
            "languages.provideFormattingEdits",
            "languages.provideCodeActions",
        ]);
        for (const { method, params } of h.requested) {
            expect(params, method).toMatchObject({ uri: SYNCED, languageId: "typescript", version: 7 });
            expect(params, method).toMatchObject(batched.has(method) ? { handles: [1] } : { handle: 1 });
            if (positionless.has(method)) {
                expect(params, method).not.toHaveProperty("line");
            } else {
                expect(params, method).toMatchObject({ line: 2, character: 3 });
            }
        }
    });

    it("[api:DocumentRangeFormattingEditProvider.provideDocumentRangesFormattingEdits] formatting sends range or ranges as given, and neither for a document", async () => {
        const h = setupWithSync();
        const ranges = [CORE_RANGE, { start: { line: 4, character: 0 }, end: { line: 5, character: 1 } }];
        const base = { uri: SYNCED, languageId: "typescript", versionId: 7, tabSize: 4, insertSpaces: true };
        await h.customer.provideFormattingEdits(1, { ...base, ranges });
        await h.customer.provideFormattingEdits(1, { ...base, range: CORE_RANGE });
        await h.customer.provideFormattingEdits(1, base);
        const [many, one, none] = h.requested.map(({ params }) => params);
        expect(many).toMatchObject({ ranges });
        expect(many).not.toHaveProperty("range");
        expect(one).toMatchObject({ range: CORE_RANGE });
        expect(one).not.toHaveProperty("ranges");
        expect(none).not.toHaveProperty("range");
        expect(none).not.toHaveProperty("ranges");
    });

    it("each request's reply timeout comes from the table by its method (resolve and apply have their own keys)", async () => {
        const h = setupWithSync();
        for (const c of REQUEST_CASES) await c.call(h.customer, SYNCED);
        await h.customer.resolveCompletionItem("item-1");
        await h.customer.applyCodeAction("action-1");
        const seen = h.sent.mock.calls.map(([method, , options]) => [method, options?.timeoutMs]);
        expect(seen).toEqual(
            [...REQUEST_CASES.map((c) => c.method), "languages.resolveCompletionItem", "languages.applyCodeAction"].map(
                (method) => [method, TIMEOUTS[method as keyof RequestTimeouts]],
            ),
        );
        expect(seen).toContainEqual(["languages.provideCompletionItems", undefined]);
        expect(seen).toContainEqual(["languages.provideFormattingEdits", undefined]);
        expect(seen).toContainEqual(["languages.provideImplementation", undefined]);
    });
});

const CORE_RANGE = { start: { line: 2, character: 4 }, end: { line: 2, character: 9 } };

type Answer = (params: unknown, token: ICancellationToken) => unknown;

function setupAnswering(answers: Readonly<Record<string, Answer>>) {
    const customer = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
    const [a, b] = createInProcessChannelPair();
    const peer = new RpcEndpoint(b);
    const hostRpc: HostRpc = new RpcEndpoint(a);
    const sent = vi.spyOn(hostRpc, "request");
    const attachment = customer.attach({ rpc: hostRpc, logger: undefined });
    for (const [method, answer] of Object.entries(answers)) peer.handleRequest(method, answer);
    return { customer, sent, peer, attachment };
}

function answerAll(answer: Answer): Record<string, Answer> {
    return Object.fromEntries(Object.keys(EMPTY_WIRE).map((method) => [method, answer]));
}

function emptyResult(c: IRequestCase, renameError: string): unknown {
    return c.method === "languages.provideRenameEdits" ? { applied: false, error: renameError } : c.empty;
}

describe("LanguageFeaturesCustomer — subprocess reply in core form", () => {
    it("batched replies are aligned by provider: a missing element is empty for its provider", async () => {
        const h = setupAnswering({
            "languages.provideCompletionItems": () => [
                { items: [{ label: "a", insertText: "a", range: CORE_RANGE }], isIncomplete: true },
            ],
            "languages.provideInlineCompletions": () => [[{ insertText: "x", range: CORE_RANGE }]],
            "languages.provideFoldingRanges": () => [
                [
                    { start: 1, end: 4, kind: 3 },
                    { start: 6, end: 6 },
                ],
            ],
        });
        const c = h.customer;
        // Only the same request object forms a batch.
        const req = anyRequest(SYNCED);
        expect(await Promise.all([c.provideCompletionItems(1, req), c.provideCompletionItems(2, req)])).toEqual([
            { items: [{ label: "a", insertText: "a", range: CORE_RANGE }], isIncomplete: true },
            { items: [], isIncomplete: false },
        ]);
        expect(await Promise.all([c.provideInlineCompletions(1, req), c.provideInlineCompletions(2, req)])).toEqual([
            [{ insertText: "x", range: CORE_RANGE }],
            [],
        ]);
        // A degenerate range is filtered out by the conversion to core regions.
        expect(await Promise.all([c.provideFoldingRanges(1, req), c.provideFoldingRanges(2, req)])).toEqual([
            [{ startLine: 1, endLine: 4, isCollapsed: false }],
            [],
        ]);
    });

    it("single replies are converted to core form", async () => {
        const h = setupAnswering({
            "languages.resolveCompletionItem": () => ({
                detail: "d",
                additionalEdits: [{ range: CORE_RANGE, text: "import x\n" }],
            }),
            "languages.provideDefinition": () => [{ uri: "file:///b.ts", range: CORE_RANGE }],
            "languages.provideImplementation": () => [{ uri: "file:///i.ts", range: CORE_RANGE }],
            "languages.provideTypeDefinition": () => [{ uri: "file:///t.ts", range: CORE_RANGE }],
            "languages.provideDeclaration": () => [{ uri: "file:///e.ts", range: CORE_RANGE }],
            "languages.provideHover": () => ({ contents: ["**x**"], range: CORE_RANGE }),
            "languages.provideReferences": () => [{ uri: "file:///c.ts", range: CORE_RANGE }],
            "languages.provideSignatureHelp": () => ({
                signatures: [{ label: "f(a)", parameters: [] }],
                activeSignature: 0,
                activeParameter: -1,
            }),
            "languages.provideFormattingEdits": () => [{ range: CORE_RANGE, text: "  " }],
            "languages.provideCodeActions": () => [{ id: "1.0", title: "Fix", kind: "quickfix", isPreferred: true }],
            "languages.applyCodeAction": () => true,
            "languages.prepareRename": () => ({ placeholder: "value" }),
            "languages.provideRenameEdits": () => ({ applied: false, error: "Invalid name" }),
        });
        const c = h.customer;
        expect(await c.resolveCompletionItem("1.0")).toEqual({
            detail: "d",
            additionalEdits: [{ range: CORE_RANGE, text: "import x\n" }],
        });
        expect(await c.provideDefinition(1, anyRequest(SYNCED))).toEqual([{ uri: "file:///b.ts", range: CORE_RANGE }]);
        expect(await c.provideImplementation(1, anyRequest(SYNCED))).toEqual([
            { uri: "file:///i.ts", range: CORE_RANGE },
        ]);
        expect(await c.provideTypeDefinition(1, anyRequest(SYNCED))).toEqual([
            { uri: "file:///t.ts", range: CORE_RANGE },
        ]);
        expect(await c.provideDeclaration(1, anyRequest(SYNCED))).toEqual([{ uri: "file:///e.ts", range: CORE_RANGE }]);
        expect(await c.provideHover(1, anyRequest(SYNCED))).toEqual({ contents: ["**x**"], range: CORE_RANGE });
        expect(await c.provideReferences(1, anyRequest(SYNCED))).toEqual([{ uri: "file:///c.ts", range: CORE_RANGE }]);
        expect(await c.provideSignatureHelp(1, anyRequest(SYNCED))).toEqual({
            signatures: [{ label: "f(a)", parameters: [] }],
            activeSignature: 0,
            activeParameter: -1,
        });
        expect(await c.provideFormattingEdits(1, anyRequest(SYNCED))).toEqual([{ range: CORE_RANGE, text: "  " }]);
        expect(await c.provideCodeActions(1, anyRequest(SYNCED))).toEqual([
            { id: "1.0", title: "Fix", kind: "quickfix", isPreferred: true },
        ]);
        expect(await c.applyCodeAction("1.0")).toBe(true);
        expect(await c.prepareRename(1, anyRequest(SYNCED))).toEqual({ kind: "name", name: "value" });
        expect(await c.provideRenameEdits(1, anyRequest(SYNCED), "renamed")).toEqual({
            applied: false,
            error: "Invalid name",
        });
    });

    it("subprocess `nothing to say` is empty in core form", async () => {
        const empty = setupAnswering(
            Object.fromEntries(Object.entries(EMPTY_WIRE).map(([method, value]) => [method, () => value])),
        );
        for (const c of REQUEST_CASES) {
            const expected = c.method === "languages.provideRenameEdits" ? { applied: false } : c.empty;
            await expect(c.call(empty.customer, SYNCED), c.name).resolves.toEqual(expected);
        }
        expect(await empty.customer.resolveCompletionItem("1.0")).toBeNull();
        expect(await empty.customer.applyCodeAction("1.0")).toBe(false);
    });
});

describe("LanguageFeaturesCustomer — request failure", () => {
    it("RPC rejection — empty reply of every kind; rename — rejection WITH a message", async () => {
        const h = setupAnswering(
            answerAll(() => {
                throw new Error("boom");
            }),
        );
        for (const c of REQUEST_CASES) {
            await expect(c.call(h.customer, SYNCED), c.name).resolves.toEqual(emptyResult(c, "Rename timed out"));
        }
        expect(await h.customer.resolveCompletionItem("1.0")).toBeNull();
        expect(await h.customer.applyCodeAction("1.0")).toBe(false);
    });

    it("expired timeout — empty reply, the user learns the rename did not happen", async () => {
        const h = setupAnswering(answerAll(() => new Promise<never>(() => undefined)));
        await expect(h.customer.provideHover(1, anyRequest(SYNCED))).resolves.toBeUndefined();
        await expect(h.customer.provideRenameEdits(1, anyRequest(SYNCED), "renamed")).resolves.toEqual({
            applied: false,
            error: "Rename timed out",
        });
    });

    it("no spawn — empty reply of every kind without asking about sync", async () => {
        const asked: string[] = [];
        const customer = new LanguageFeaturesCustomer(
            TIMEOUTS,
            (uri) => {
                asked.push(uri);
                return true;
            },
            undefined,
        );
        for (const c of REQUEST_CASES) {
            await expect(c.call(customer, SYNCED), c.name).resolves.toEqual(emptyResult(c, "Rename failed"));
        }
        expect(await customer.resolveCompletionItem("1.0")).toBeNull();
        expect(await customer.applyCodeAction("1.0")).toBe(false);
        expect(asked).toEqual([]);
    });
});

describe("LanguageFeaturesCustomer — inline completions request options", () => {
    it("the request's own timeout and the core token go into options; without one — the table timeout", async () => {
        const h = setupAnswering({ "languages.provideInlineCompletions": () => [[]] });
        const caller = new CancellationTokenSource();
        await h.customer.provideInlineCompletions(
            1,
            { ...(anyRequest(SYNCED) as object), timeoutMs: 7 } as never,
            caller.token,
        );
        await h.customer.provideInlineCompletions(1, anyRequest(SYNCED));
        expect(h.sent.mock.calls.map(([, , options]) => options)).toStrictEqual([
            { timeoutMs: 7, token: caller.token },
            { timeoutMs: TIMEOUTS["languages.provideInlineCompletions"], token: CancellationTokenNone },
        ]);
        await h.customer.provideHover(1, anyRequest(SYNCED));
        expect(h.sent.mock.calls.at(-1)?.[2]).toStrictEqual({ timeoutMs: TIMEOUTS["languages.provideHover"] });
    });
});

describe("LanguageFeaturesCustomer — semantic tokens", () => {
    const REQ = { uri: SYNCED, languageId: "typescript", versionId: 7 };
    const RANGE_REQ = { ...REQ, range: CORE_RANGE };

    it("document: wire params, no timeout; reply in core form with resultId as a string", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.provideDocumentSemanticTokens": (params) => {
                seen.push(params);
                return seen.length === 1
                    ? { id: 3, type: "full", data: [0, 1, 2, 3, 4] }
                    : { id: 4, type: "delta", deltas: [{ start: 1, deleteCount: 2 }] };
            },
        });
        const token = new CancellationTokenSource().token;
        expect(await h.customer.provideDocumentSemanticTokens(5, REQ, 2, token)).toStrictEqual({
            resultId: "3",
            data: new Uint32Array([0, 1, 2, 3, 4]),
        });
        expect(await h.customer.provideDocumentSemanticTokens(5, REQ, 3)).toStrictEqual({
            resultId: "4",
            edits: [{ start: 1, deleteCount: 2, data: undefined }],
        });
        expect(seen[0]).toStrictEqual({
            handle: 5,
            uri: SYNCED,
            languageId: "typescript",
            version: 7,
            previousResultId: 2,
        });
        expect(h.sent.mock.calls[0][2]).toStrictEqual({ timeoutMs: undefined, token });
    });

    it("range: the range goes over the wire; a delta in the reply throws Unexpected", async () => {
        const seen: unknown[] = [];
        const answers: unknown[] = [
            { id: 0, type: "full", data: [1, 2, 3, 4, 5] },
            null,
            { id: 0, type: "delta", deltas: [] },
        ];
        const h = setupAnswering({
            "languages.provideDocumentRangeSemanticTokens": (params) => {
                seen.push(params);
                return answers.shift();
            },
        });
        expect(await h.customer.provideDocumentRangeSemanticTokens(6, RANGE_REQ)).toStrictEqual({
            resultId: "0",
            data: new Uint32Array([1, 2, 3, 4, 5]),
        });
        expect(seen[0]).toStrictEqual({
            handle: 6,
            uri: SYNCED,
            languageId: "typescript",
            version: 7,
            range: CORE_RANGE,
        });
        expect(await h.customer.provideDocumentRangeSemanticTokens(6, RANGE_REQ)).toBeNull();
        await expect(h.customer.provideDocumentRangeSemanticTokens(6, RANGE_REQ)).rejects.toThrow("Unexpected");
    });

    it("RPC rejection throws (not null): the consumer keeps its previous tokens", async () => {
        const h = setupAnswering({
            "languages.provideDocumentSemanticTokens": () => Promise.reject(new Error("busy")),
            "languages.provideDocumentRangeSemanticTokens": () => Promise.reject(new Error("down")),
        });
        await expect(h.customer.provideDocumentSemanticTokens(1, REQ, 0)).rejects.toThrow("busy");
        await expect(h.customer.provideDocumentRangeSemanticTokens(1, RANGE_REQ)).rejects.toThrow("down");
    });

    it("no spawn or document not synced — null without RPC", async () => {
        const noHost = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await noHost.provideDocumentSemanticTokens(1, REQ, 0)).toBeNull();
        expect(await noHost.provideDocumentRangeSemanticTokens(1, RANGE_REQ)).toBeNull();
        noHost.releaseDocumentSemanticTokens(1, 2);

        const h = setupWithSync();
        const unsynced = { ...REQ, uri: UNSYNCED };
        expect(await h.customer.provideDocumentSemanticTokens(1, unsynced, 0)).toBeNull();
        expect(await h.customer.provideDocumentRangeSemanticTokens(1, { ...unsynced, range: CORE_RANGE })).toBeNull();
        expect(h.sent).not.toHaveBeenCalled();
    });

    it("the accepted inline completion's command and the release go as notifications; no spawn — nothing", async () => {
        const h = setup();
        const run = vi.fn();
        const released = vi.fn();
        h.peer.handleNotification("languages.executeInlineCompletionCommand", run);
        h.peer.handleNotification("languages.releaseInlineCompletions", released);
        h.customer.executeInlineCompletionCommand([3, 1]);
        h.customer.releaseInlineCompletions(3);
        await flushMicrotasks();
        expect(run.mock.calls).toEqual([[{ commandId: [3, 1] }]]);
        expect(released.mock.calls).toEqual([[{ cacheId: 3 }]]);

        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(() => {
            detached.executeInlineCompletionCommand([3, 1]);
            detached.releaseInlineCompletions(3);
        }).not.toThrow();
    });

    it("releaseCallHierarchy goes as a notification with handle and session", async () => {
        const customer = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        const [a, b] = createInProcessChannelPair();
        const peer = new RpcEndpoint(b);
        const released: unknown[] = [];
        peer.handleNotification("languages.releaseCallHierarchy", (params) => released.push(params));
        customer.attach({ rpc: new RpcEndpoint(a), logger: undefined });
        customer.releaseCallHierarchy(3, 9);
        await flushMicrotasks();
        expect(released).toStrictEqual([{ handle: 3, sessionId: 9 }]);
    });

    it("releaseTypeHierarchy goes as a notification with handle and session", async () => {
        const customer = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        const [a, b] = createInProcessChannelPair();
        const peer = new RpcEndpoint(b);
        const released: unknown[] = [];
        peer.handleNotification("languages.releaseTypeHierarchy", (params) => released.push(params));
        customer.attach({ rpc: new RpcEndpoint(a), logger: undefined });
        customer.releaseTypeHierarchy(3, 9);
        await flushMicrotasks();
        expect(released).toStrictEqual([{ handle: 3, sessionId: 9 }]);
    });

    it("releaseDocumentSemanticTokens goes as a notification with handle and id", async () => {
        const customer = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        const [a, b] = createInProcessChannelPair();
        const peer = new RpcEndpoint(b);
        const released: unknown[] = [];
        peer.handleNotification("languages.releaseDocumentSemanticTokens", (params) => released.push(params));
        customer.attach({ rpc: new RpcEndpoint(a), logger: undefined });
        customer.releaseDocumentSemanticTokens(3, 9);
        await flushMicrotasks();
        expect(released).toStrictEqual([{ handle: 3, resultId: 9 }]);
    });

    it("onDidChangeSemanticTokens — only for a declared handle", async () => {
        const h = setup();
        const changed = vi.fn();
        h.customer.onDidChangeSemanticTokens(changed);
        h.peer.notify("languages.register", { handle: 4, kind: "semanticTokens", selector: [] });
        await flushMicrotasks();
        h.peer.notify("languages.didChangeSemanticTokens", { handle: 4 });
        h.peer.notify("languages.didChangeSemanticTokens", { handle: 8 });
        h.peer.notify("languages.didChangeSemanticTokens", null);
        h.peer.notify("languages.didChangeSemanticTokens", { handle: "4" });
        await flushMicrotasks();
        expect(changed.mock.calls).toStrictEqual([[4]]);
    });
});

describe("LanguageFeaturesCustomer — selection ranges", () => {
    const REQ = { uri: SYNCED, languageId: "typescript", versionId: 7, positions: [{ line: 2, character: 4 }] };

    it("cursor positions and the token go over the wire, the reply is returned as is", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.provideSelectionRanges": (params) => {
                seen.push(params);
                return [[CORE_RANGE]];
            },
        });
        const caller = new CancellationTokenSource();
        expect(await h.customer.provideSelectionRanges(1, REQ, caller.token)).toEqual([[CORE_RANGE]]);
        expect(seen).toEqual([
            { handle: 1, uri: SYNCED, languageId: "typescript", version: 7, positions: REQ.positions },
        ]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
    });

    it("call hierarchy: position params, session and item ids go over the wire, replies as is", async () => {
        const seen: unknown[] = [];
        const session = { sessionId: 40, items: [] };
        const h = setupAnswering({
            "languages.prepareCallHierarchy": (params) => {
                seen.push(params);
                return session;
            },
            "languages.provideCallHierarchyIncomingCalls": (params) => {
                seen.push(params);
                return [{ incoming: true }];
            },
            "languages.provideCallHierarchyOutgoingCalls": (params) => {
                seen.push(params);
                return [{ outgoing: true }];
            },
        });
        const request = { uri: SYNCED, languageId: "typescript", versionId: 7, line: 2, character: 3 };
        const caller = new CancellationTokenSource();
        expect(await h.customer.prepareCallHierarchy(1, request, caller.token)).toEqual(session);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
        expect(await h.customer.provideCallHierarchyIncomingCalls(1, 40, 2, caller.token)).toEqual([
            { incoming: true },
        ]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
        expect(await h.customer.provideCallHierarchyOutgoingCalls(1, 40, 3, caller.token)).toEqual([
            { outgoing: true },
        ]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
        expect(seen).toEqual([
            { handle: 1, uri: SYNCED, languageId: "typescript", version: 7, line: 2, character: 3 },
            { handle: 1, sessionId: 40, itemId: 2 },
            { handle: 1, sessionId: 40, itemId: 3 },
        ]);
    });

    it("call hierarchy without a subprocess: no session, no calls, a release is silent", async () => {
        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        const request = { uri: SYNCED, languageId: "typescript", versionId: 7, line: 0, character: 0 };
        expect(await detached.prepareCallHierarchy(1, request)).toBeNull();
        expect(await detached.provideCallHierarchyIncomingCalls(1, 40, 2)).toEqual([]);
        expect(await detached.provideCallHierarchyOutgoingCalls(1, 40, 2)).toEqual([]);
        expect(() => {
            detached.releaseCallHierarchy(1, 40);
        }).not.toThrow();
    });

    it("type hierarchy: session, supertypes and subtypes go with the handle and the caller's token", async () => {
        const seen: unknown[] = [];
        const session = { sessionId: 40, items: [] };
        const h = setupAnswering({
            "languages.prepareTypeHierarchy": (params) => {
                seen.push(params);
                return session;
            },
            "languages.provideTypeHierarchySupertypes": (params) => {
                seen.push(params);
                return [{ supertype: true }];
            },
            "languages.provideTypeHierarchySubtypes": (params) => {
                seen.push(params);
                return [{ subtype: true }];
            },
        });
        const request = { uri: SYNCED, languageId: "typescript", versionId: 7, line: 2, character: 3 };
        const caller = new CancellationTokenSource();
        expect(await h.customer.prepareTypeHierarchy(1, request, caller.token)).toEqual(session);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
        expect(await h.customer.provideTypeHierarchySupertypes(1, 40, 2, caller.token)).toEqual([{ supertype: true }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
        expect(await h.customer.provideTypeHierarchySubtypes(1, 40, 3, caller.token)).toEqual([{ subtype: true }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
        expect(seen).toEqual([
            { handle: 1, uri: SYNCED, languageId: "typescript", version: 7, line: 2, character: 3 },
            { handle: 1, sessionId: 40, itemId: 2 },
            { handle: 1, sessionId: 40, itemId: 3 },
        ]);
    });

    it("type hierarchy without a subprocess: no session, no types, a release is silent", async () => {
        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        const request = { uri: SYNCED, languageId: "typescript", versionId: 7, line: 0, character: 0 };
        expect(await detached.prepareTypeHierarchy(1, request)).toBeNull();
        expect(await detached.provideTypeHierarchySupertypes(1, 40, 2)).toEqual([]);
        expect(await detached.provideTypeHierarchySubtypes(1, 40, 2)).toEqual([]);
        expect(() => {
            detached.releaseTypeHierarchy(1, 40);
        }).not.toThrow();
    });

    it("RPC rejection or no spawn — no selection ranges", async () => {
        const h = setupAnswering({
            "languages.provideSelectionRanges": () => {
                throw new Error("boom");
            },
        });
        expect(await h.customer.provideSelectionRanges(1, REQ)).toEqual([]);
        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await detached.provideSelectionRanges(1, REQ)).toEqual([]);
    });
});

/** A provider that is busy until it sees `$/cancelRequest`: the reply to a cancelled request still comes from the peer. */
function untilCancelled(_params: unknown, token: ICancellationToken): Promise<null> {
    return new Promise((resolve) => {
        token.onCancellationRequested(() => {
            resolve(null);
        });
    });
}

/** A minute of fake time leaves the request pending; the caller's cancel is what ends it, with the empty answer. */
async function expectWaitsUntilCancelled(start: (token: ICancellationToken) => Promise<unknown>): Promise<void> {
    vi.useFakeTimers();
    try {
        const caller = new CancellationTokenSource();
        const settled = vi.fn();
        const reply = start(caller.token);
        void reply.finally(settled);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(settled).not.toHaveBeenCalled();
        caller.cancel();
        expect(await reply).toBeNull();
    } finally {
        vi.useRealTimers();
    }
}

describe("LanguageFeaturesCustomer — no deadline on what a busy jdt.ls takes over 5 s to answer", () => {
    const AT = { uri: SYNCED, languageId: "java", versionId: 7, line: 0, character: 1 };

    it("implementations: only the token ends the wait, as upstream", async () => {
        await expectWaitsUntilCancelled((token) => {
            const hung = setupAnswering({ "languages.provideImplementation": untilCancelled });
            return hung.customer.provideImplementation(1, AT, token);
        });
    });

    // The first `;` after the import takes jdt.ls about 6 s: with a deadline the format is lost, the second `;` formats.
    it("format on type: only the token ends the wait, as upstream", async () => {
        await expectWaitsUntilCancelled((token) => {
            const hung = setupAnswering({ "languages.provideOnTypeFormattingEdits": untilCancelled });
            return hung.customer.provideOnTypeFormattingEdits(
                1,
                {
                    uri: SYNCED,
                    languageId: "java",
                    versionId: 7,
                    position: { line: 0, character: 1 },
                    ch: ";",
                    tabSize: 4,
                    insertSpaces: true,
                },
                token,
            );
        });
    });

    it("call hierarchy: prepare, incoming and outgoing wait only for the token, as upstream", async () => {
        await expectWaitsUntilCancelled((token) => {
            const hung = setupAnswering({ "languages.prepareCallHierarchy": untilCancelled });
            return hung.customer.prepareCallHierarchy(1, AT, token);
        });
        await expectWaitsUntilCancelled((token) => {
            const hung = setupAnswering({ "languages.provideCallHierarchyIncomingCalls": untilCancelled });
            return hung.customer.provideCallHierarchyIncomingCalls(1, 2, 3, token);
        });
        await expectWaitsUntilCancelled((token) => {
            const hung = setupAnswering({ "languages.provideCallHierarchyOutgoingCalls": untilCancelled });
            return hung.customer.provideCallHierarchyOutgoingCalls(1, 2, 3, token);
        });
    });

    it("type hierarchy: prepare, supertypes and subtypes wait only for the token, as upstream", async () => {
        await expectWaitsUntilCancelled((token) => {
            const hung = setupAnswering({ "languages.prepareTypeHierarchy": untilCancelled });
            return hung.customer.prepareTypeHierarchy(1, AT, token);
        });
        await expectWaitsUntilCancelled((token) => {
            const hung = setupAnswering({ "languages.provideTypeHierarchySupertypes": untilCancelled });
            return hung.customer.provideTypeHierarchySupertypes(1, 2, 3, token);
        });
        await expectWaitsUntilCancelled((token) => {
            const hung = setupAnswering({ "languages.provideTypeHierarchySubtypes": untilCancelled });
            return hung.customer.provideTypeHierarchySubtypes(1, 2, 3, token);
        });
    });
});

describe("LanguageFeaturesCustomer — document paste edits", () => {
    const REQ = {
        uri: SYNCED,
        languageId: "typescript",
        versionId: 7,
        ranges: [CORE_RANGE],
        dataTransfer: [["text/plain", "abc"]] as const,
        triggerKind: 1 as const,
        only: "upper",
    };

    it("the paste goes over the wire and the answer comes back; no deadline, only the token ends the wait", async () => {
        const seen: unknown[] = [];
        const answer = { cacheId: 3, edits: [{ index: 0, kind: "k", yieldTo: [], insertText: "ABC" }] };
        const h = setupAnswering({
            "languages.provideDocumentPasteEdits": (params) => {
                seen.push(params);
                return answer;
            },
        });
        expect(await h.customer.provideDocumentPasteEdits(1, REQ)).toEqual(answer);
        expect(seen).toEqual([
            {
                handle: 1,
                uri: SYNCED,
                languageId: "typescript",
                version: 7,
                ranges: [CORE_RANGE],
                dataTransfer: [["text/plain", "abc"]],
                triggerKind: 1,
                only: "upper",
            },
        ]);
        await expectWaitsUntilCancelled((token) => {
            const hung = setupAnswering({ "languages.provideDocumentPasteEdits": untilCancelled });
            return hung.customer.provideDocumentPasteEdits(1, REQ, token);
        });
    });

    it("the copy goes over the wire without a deadline, and the items come back", async () => {
        const seen: unknown[] = [];
        const items = [["application/x-demo", "{}", "id"]] as const;
        const h = setupAnswering({
            "languages.prepareDocumentPaste": (params) => {
                seen.push(params);
                return items;
            },
        });
        const { dataTransfer: _, triggerKind: _triggerKind, only: _only, ...copy } = REQ;
        expect(await h.customer.prepareDocumentPaste(1, copy)).toEqual(items);
        expect(seen).toEqual([{ handle: 1, uri: SYNCED, languageId: "typescript", version: 7, ranges: [CORE_RANGE] }]);
        await expectWaitsUntilCancelled((token) => {
            const hung = setupAnswering({ "languages.prepareDocumentPaste": untilCancelled });
            return hung.customer.prepareDocumentPaste(1, copy, token);
        });
    });

    it("no spawn or a dead host is a plain paste (null)", async () => {
        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await detached.prepareDocumentPaste(1, REQ)).toBeNull();
        expect(await detached.provideDocumentPasteEdits(1, REQ)).toBeNull();
        expect(await detached.resolveDocumentPasteEdit(1, [3, 0])).toBeNull();
        detached.releaseDocumentPasteEdits(1, 3);
    });

    it("resolve goes by the address with the token and rejects with the provider's failure", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.resolveDocumentPasteEdit": (params) => {
                seen.push(params);
                if (seen.length > 1) throw new Error("boom");
                return { insertText: "late" };
            },
        });
        const { token } = new CancellationTokenSource();
        expect(await h.customer.resolveDocumentPasteEdit(1, [3, 0], token)).toEqual({ insertText: "late" });
        expect(seen).toEqual([{ handle: 1, cacheId: [3, 0] }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token, timeoutMs: undefined });
        await expect(h.customer.resolveDocumentPasteEdit(1, [3, 0])).rejects.toThrow("boom");
    });

    it("release: a notification with the handle and the list", async () => {
        const h = setup();
        const released = vi.fn();
        h.peer.handleNotification("languages.releaseDocumentPasteEdits", released);
        h.customer.releaseDocumentPasteEdits(2, 3);
        await flushMicrotasks();
        expect(released).toHaveBeenCalledWith({ handle: 2, cacheId: 3 });
    });
});

describe("LanguageFeaturesCustomer — inlay hints", () => {
    const REQ = { uri: SYNCED, languageId: "typescript", versionId: 7, range: CORE_RANGE };
    const AT = { line: 0, character: 1 };

    it("the document, the range and the token go over the wire; the reply becomes core hints without the broken ones", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.provideInlayHints": (params) => {
                seen.push(params);
                return {
                    cacheId: 3,
                    hints: [
                        { cacheId: [3, 0], position: AT, label: [{ value: "name" }], kind: 2 },
                        { cacheId: [3, 1], position: AT, label: "broken", kind: 9 as 1 },
                    ],
                };
            },
        });
        const caller = new CancellationTokenSource();
        expect(await h.customer.provideInlayHints(1, REQ, caller.token)).toEqual({
            cacheId: 3,
            hints: [{ cacheId: [3, 0], position: AT, label: [{ label: "name" }], kind: 2 }],
        });
        expect(seen).toEqual([{ handle: 1, uri: SYNCED, languageId: "typescript", version: 7, range: CORE_RANGE }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token, timeoutMs: undefined });
    });

    it("no deadline, as upstream: a slow server's answer still arrives, only the token ends the wait", async () => {
        await expectWaitsUntilCancelled((token) => {
            const hung = setupAnswering({ "languages.provideInlayHints": untilCancelled });
            return hung.customer.provideInlayHints(1, REQ, token);
        });
    });

    it("RPC rejection, no spawn or an unsynced document — no hints (null)", async () => {
        const h = setupAnswering({
            "languages.provideInlayHints": () => {
                throw new Error("boom");
            },
        });
        expect(await h.customer.provideInlayHints(1, REQ)).toBeNull();

        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await detached.provideInlayHints(1, REQ)).toBeNull();
        const unsynced = new LanguageFeaturesCustomer(TIMEOUTS, () => false, undefined);
        const [a] = createInProcessChannelPair();
        unsynced.attach({ rpc: new RpcEndpoint(a), logger: undefined });
        expect(await unsynced.provideInlayHints(1, REQ)).toBeNull();
    });

    it("resolve: the address and the token go over the wire without a deadline; no answer is null", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.resolveInlayHint": (params) => {
                seen.push(params);
                return { label: [{ value: "name" }], tooltip: "late" };
            },
        });
        const caller = new CancellationTokenSource();
        expect(await h.customer.resolveInlayHint(1, [3, 0], caller.token)).toEqual({
            label: [{ label: "name" }],
            tooltip: "late",
        });
        expect(seen).toEqual([{ handle: 1, cacheId: [3, 0] }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token, timeoutMs: undefined });

        const empty = setupAnswering({ "languages.resolveInlayHint": () => null });
        expect(await empty.customer.resolveInlayHint(1, [3, 0])).toBeNull();
        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await detached.resolveInlayHint(1, [3, 0])).toBeNull();
    });

    it("resolve: a failure rejects, so that the core asks again", async () => {
        const failing = setupAnswering({
            "languages.resolveInlayHint": () => {
                throw new Error("boom");
            },
        });
        await expect(failing.customer.resolveInlayHint(1, [3, 0])).rejects.toThrow("boom");
    });

    it("release: a notification with the session; no spawn — nothing", async () => {
        const h = setup();
        const released = vi.fn();
        h.peer.handleNotification("languages.releaseInlayHints", released);
        h.customer.releaseInlayHints(2, 3);
        await flushMicrotasks();
        expect(released).toHaveBeenCalledWith({ handle: 2, cacheId: 3 });

        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(() => {
            detached.releaseInlayHints(2, 3);
        }).not.toThrow();
    });

    it("execute: the address of the part goes over the wire without a timeout, the failure of the command rejects", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.executeInlayHintCommand": (params) => {
                seen.push(params);
            },
        });
        await h.customer.executeInlayHintCommand(1, [3, 0], 2);
        expect(seen).toEqual([{ handle: 1, cacheId: [3, 0], part: 2 }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ timeoutMs: undefined });

        const failing = setupAnswering({
            "languages.executeInlayHintCommand": () => {
                throw new Error("command exploded");
            },
        });
        await expect(failing.customer.executeInlayHintCommand(1, [3, 0], 2)).rejects.toThrow("command exploded");
    });

    it("onDidChangeInlayHints — only for a declared handle", async () => {
        const h = setup();
        const changed = vi.fn();
        h.customer.onDidChangeInlayHints(changed);
        h.peer.notify("languages.register", { handle: 4, kind: "inlayHints", selector: [] });
        await flushMicrotasks();
        h.peer.notify("languages.didChangeInlayHints", { handle: 4 });
        h.peer.notify("languages.didChangeInlayHints", { handle: 8 });
        h.peer.notify("languages.didChangeInlayHints", null);
        await flushMicrotasks();
        expect(changed.mock.calls).toStrictEqual([[4]]);
    });
});

describe("LanguageFeaturesCustomer — code lens", () => {
    const REQ = { uri: SYNCED, languageId: "typescript", versionId: 7 };
    const LENS = { cacheId: [3, 0] as const, range: CORE_RANGE, command: { id: "run", title: "Run" } };

    it("provide: the document and the token go over the wire, a broken lens costs itself", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.provideCodeLenses": (params) => {
                seen.push(params);
                return { cacheId: 3, lenses: [LENS, { range: CORE_RANGE }] };
            },
        });
        const caller = new CancellationTokenSource();
        expect(await h.customer.provideCodeLenses(1, REQ, caller.token)).toEqual({ cacheId: 3, lenses: [LENS] });
        expect(seen).toEqual([{ handle: 1, uri: SYNCED, languageId: "typescript", version: 7 }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token, timeoutMs: undefined });
    });

    it("provide: no deadline, as upstream — only the token ends the wait", async () => {
        await expectWaitsUntilCancelled((token) => {
            const hung = setupAnswering({ "languages.provideCodeLenses": untilCancelled });
            return hung.customer.provideCodeLenses(1, REQ, token);
        });
    });

    it("resolve: no deadline, as upstream — jdt.ls counts references only after its import, only the token ends the wait", async () => {
        await expectWaitsUntilCancelled((token) => {
            const hung = setupAnswering({ "languages.resolveCodeLens": untilCancelled });
            return hung.customer.resolveCodeLens(1, [3, 0], token);
        });
    });

    it("provide: RPC rejection, no spawn or an unsynced document — null", async () => {
        const h = setupAnswering({
            "languages.provideCodeLenses": () => {
                throw new Error("boom");
            },
        });
        expect(await h.customer.provideCodeLenses(1, REQ)).toBeNull();

        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await detached.provideCodeLenses(1, REQ)).toBeNull();
        const unsynced = new LanguageFeaturesCustomer(TIMEOUTS, () => false, undefined);
        const [a] = createInProcessChannelPair();
        unsynced.attach({ rpc: new RpcEndpoint(a), logger: undefined });
        expect(await unsynced.provideCodeLenses(1, REQ)).toBeNull();
    });

    it("resolve: the address and the token go over the wire; no answer and a failure are null", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.resolveCodeLens": (params) => {
                seen.push(params);
                return LENS;
            },
        });
        const caller = new CancellationTokenSource();
        expect(await h.customer.resolveCodeLens(1, [3, 0], caller.token)).toEqual(LENS);
        expect(seen).toEqual([{ handle: 1, cacheId: [3, 0] }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token, timeoutMs: undefined });

        const empty = setupAnswering({ "languages.resolveCodeLens": () => null });
        expect(await empty.customer.resolveCodeLens(1, [3, 0])).toBeNull();
        const failing = setupAnswering({
            "languages.resolveCodeLens": () => {
                throw new Error("boom");
            },
        });
        expect(await failing.customer.resolveCodeLens(1, [3, 0])).toBeNull();
    });

    it("release: a notification with the session; no spawn — nothing", async () => {
        const h = setup();
        const released = vi.fn();
        h.peer.handleNotification("languages.releaseCodeLenses", released);
        h.customer.releaseCodeLenses(2, 3);
        await flushMicrotasks();
        expect(released).toHaveBeenCalledWith({ handle: 2, cacheId: 3 });

        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(() => {
            detached.releaseCodeLenses(2, 3);
        }).not.toThrow();
    });

    it("execute: the address goes over the wire without a timeout, the failure of the command rejects", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.executeCodeLensCommand": (params) => {
                seen.push(params);
            },
        });
        await h.customer.executeCodeLensCommand(1, [3, 0]);
        expect(seen).toEqual([{ handle: 1, cacheId: [3, 0] }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ timeoutMs: undefined });

        const failing = setupAnswering({
            "languages.executeCodeLensCommand": () => {
                throw new Error("command exploded");
            },
        });
        await expect(failing.customer.executeCodeLensCommand(1, [3, 0])).rejects.toThrow("command exploded");

        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        await expect(detached.executeCodeLensCommand(1, [3, 0])).resolves.toBeUndefined();
    });

    it("onDidChangeCodeLenses — only for a declared handle", async () => {
        const h = setup();
        const changed = vi.fn();
        h.customer.onDidChangeCodeLenses(changed);
        h.peer.notify("languages.register", { handle: 4, kind: "codeLens", selector: [] });
        await flushMicrotasks();
        h.peer.notify("languages.didChangeCodeLenses", { handle: 4 });
        h.peer.notify("languages.didChangeCodeLenses", { handle: 8 });
        h.peer.notify("languages.didChangeCodeLenses", null);
        await flushMicrotasks();
        expect(changed.mock.calls).toStrictEqual([[4]]);
    });
});

describe("LanguageFeaturesCustomer — document colors", () => {
    const REQ = { uri: SYNCED, languageId: "css", versionId: 7, document: {} as ITextDocument };
    const RED = { range: CORE_RANGE, color: { red: 1, green: 0, blue: 0, alpha: 1 } };

    it("the document and the token go over the wire, the reply is returned as is", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.provideDocumentColors": (params) => {
                seen.push(params);
                return [RED];
            },
        });
        const caller = new CancellationTokenSource();
        expect(await h.customer.provideDocumentColors(1, REQ, caller.token)).toEqual([RED]);
        expect(seen).toEqual([{ handle: 1, uri: SYNCED, languageId: "css", version: 7 }]);
        // No deadline, as upstream: Tailwind's server answers only once its project is built, and nothing asks again.
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token, timeoutMs: undefined });
    });

    it("RPC rejection, no spawn or an unsynced document — no colors (null)", async () => {
        const h = setupAnswering({
            "languages.provideDocumentColors": () => {
                throw new Error("boom");
            },
        });
        expect(await h.customer.provideDocumentColors(1, REQ)).toBeNull();

        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await detached.provideDocumentColors(1, REQ)).toBeNull();
        const unsynced = new LanguageFeaturesCustomer(TIMEOUTS, () => false, undefined);
        const [a] = createInProcessChannelPair();
        unsynced.attach({ rpc: new RpcEndpoint(a), logger: undefined });
        expect(await unsynced.provideDocumentColors(1, REQ)).toBeNull();
    });
});

describe("LanguageFeaturesCustomer — document symbols", () => {
    it("the caller's token goes over the wire", async () => {
        const h = setupAnswering({ "languages.provideDocumentSymbols": () => [] });
        const caller = new CancellationTokenSource();
        const request = { uri: SYNCED, languageId: "typescript", versionId: 7 };
        await h.customer.provideDocumentSymbols(1, request, caller.token);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
    });
});

describe("LanguageFeaturesCustomer — document highlights", () => {
    const REQ = { uri: SYNCED, languageId: "typescript", versionId: 7, position: { line: 2, character: 4 } };

    it("the position and the token go over the wire, the reply is returned as is", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.provideDocumentHighlights": (params) => {
                seen.push(params);
                return [{ range: CORE_RANGE, kind: 2 }];
            },
        });
        const caller = new CancellationTokenSource();
        expect(await h.customer.provideDocumentHighlights(1, REQ, caller.token)).toEqual([
            { range: CORE_RANGE, kind: 2 },
        ]);
        expect(seen).toEqual([{ handle: 1, uri: SYNCED, languageId: "typescript", version: 7, line: 2, character: 4 }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
    });

    it("RPC rejection or no spawn — declined", async () => {
        const h = setupAnswering({
            "languages.provideDocumentHighlights": () => {
                throw new Error("boom");
            },
        });
        expect(await h.customer.provideDocumentHighlights(1, REQ)).toBeNull();
        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await detached.provideDocumentHighlights(1, REQ)).toBeNull();
    });

    it("on type formatting: the position, the character and the options go over the wire", async () => {
        const seen: unknown[] = [];
        const edit = { range: CORE_RANGE, text: "x" };
        const h = setupAnswering({
            "languages.provideOnTypeFormattingEdits": (params) => {
                seen.push(params);
                return [edit];
            },
        });
        const caller = new CancellationTokenSource();
        const request = { ...REQ, ch: "\n", tabSize: 2, insertSpaces: false };
        expect(await h.customer.provideOnTypeFormattingEdits(1, request, caller.token)).toEqual([edit]);
        expect(seen).toEqual([
            {
                handle: 1,
                uri: SYNCED,
                languageId: "typescript",
                version: 7,
                line: 2,
                character: 4,
                ch: "\n",
                tabSize: 2,
                insertSpaces: false,
            },
        ]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
    });

    it("document links: the document and the token go over the wire, the list comes back", async () => {
        const seen: unknown[] = [];
        const list = { cacheId: 3, links: [{ id: 0, range: CORE_RANGE, target: "https://a.b/" }] };
        const h = setupAnswering({
            "languages.provideDocumentLinks": (params) => {
                seen.push(params);
                return list;
            },
        });
        const caller = new CancellationTokenSource();
        expect(await h.customer.provideDocumentLinks(1, LINK_REQ, caller.token)).toEqual(list);
        expect(seen).toEqual([{ handle: 1, uri: SYNCED, languageId: "typescript", version: 7 }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
    });

    it("document links: RPC rejection or no spawn — no list, no target", async () => {
        const h = setupAnswering({
            "languages.provideDocumentLinks": () => {
                throw new Error("boom");
            },
            "languages.resolveDocumentLink": () => {
                throw new Error("boom");
            },
        });
        expect(await h.customer.provideDocumentLinks(1, LINK_REQ)).toBeNull();
        expect(await h.customer.resolveDocumentLink(1, 3, 0)).toBeNull();
        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await detached.provideDocumentLinks(1, LINK_REQ)).toBeNull();
        expect(await detached.resolveDocumentLink(1, 3, 0)).toBeNull();
    });

    it("resolve document link: the ids and the token go over the wire, the target comes back", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.resolveDocumentLink": (params) => {
                seen.push(params);
                return "https://resolved/";
            },
        });
        const caller = new CancellationTokenSource();
        expect(await h.customer.resolveDocumentLink(1, 3, 2, caller.token)).toBe("https://resolved/");
        expect(seen).toEqual([{ handle: 1, cacheId: 3, id: 2 }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
    });

    it("on type formatting: RPC rejection or no spawn — no edits", async () => {
        const request = { ...REQ, ch: ";", tabSize: 4, insertSpaces: true };
        const h = setupAnswering({
            "languages.provideOnTypeFormattingEdits": () => {
                throw new Error("boom");
            },
        });
        expect(await h.customer.provideOnTypeFormattingEdits(1, request)).toEqual([]);
        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await detached.provideOnTypeFormattingEdits(1, request)).toEqual([]);
    });

    it("linked editing: the position and the token go over the wire, the pattern comes back a RegExp", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.provideLinkedEditingRanges": (params) => {
                seen.push(params);
                return { ranges: [CORE_RANGE], wordPattern: "[a-z]+", wordPatternFlags: "i" };
            },
        });
        const caller = new CancellationTokenSource();
        expect(await h.customer.provideLinkedEditingRanges(1, REQ, caller.token)).toEqual({
            ranges: [CORE_RANGE],
            wordPattern: /[a-z]+/i,
        });
        expect(seen).toEqual([{ handle: 1, uri: SYNCED, languageId: "typescript", version: 7, line: 2, character: 4 }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
    });

    it("linked editing: no pattern stays absent, so the language's applies", async () => {
        const h = setupAnswering({ "languages.provideLinkedEditingRanges": () => ({ ranges: [CORE_RANGE] }) });
        expect(await h.customer.provideLinkedEditingRanges(1, REQ)).toStrictEqual({ ranges: [CORE_RANGE] });
    });

    it("evaluatable expression: the position and the token go over the wire, the answer comes back as is", async () => {
        const seen: unknown[] = [];
        const h = setupAnswering({
            "languages.provideEvaluatableExpression": (params) => {
                seen.push(params);
                return { range: CORE_RANGE, expression: "nums" };
            },
        });
        const caller = new CancellationTokenSource();
        expect(await h.customer.provideEvaluatableExpression(1, REQ, caller.token)).toEqual({
            range: CORE_RANGE,
            expression: "nums",
        });
        expect(seen).toEqual([{ handle: 1, uri: SYNCED, languageId: "typescript", version: 7, line: 2, character: 4 }]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });
    });

    it("evaluatable expression: RPC rejection or no spawn — nothing at the position", async () => {
        const h = setupAnswering({
            "languages.provideEvaluatableExpression": () => {
                throw new Error("boom");
            },
        });
        expect(await h.customer.provideEvaluatableExpression(1, REQ)).toBeNull();
        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await detached.provideEvaluatableExpression(1, REQ)).toBeNull();
    });

    it("linked editing: RPC rejection or no spawn — declined", async () => {
        const h = setupAnswering({
            "languages.provideLinkedEditingRanges": () => {
                throw new Error("boom");
            },
        });
        expect(await h.customer.provideLinkedEditingRanges(1, REQ)).toBeNull();
        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await detached.provideLinkedEditingRanges(1, REQ)).toBeNull();
    });

    it("inline values: the view port, the context and the token go over the wire, the values come back", async () => {
        const seen: unknown[] = [];
        const values = [{ type: "variable", range: CORE_RANGE, caseSensitiveLookup: true }];
        const h = setupAnswering({
            "languages.provideInlineValues": (params) => {
                seen.push(params);
                return values;
            },
        });
        const caller = new CancellationTokenSource();
        const context = { frameId: 3, stoppedLocation: CORE_RANGE };
        const request = { uri: SYNCED, languageId: "typescript", versionId: 7, viewPort: CORE_RANGE, context };
        expect(await h.customer.provideInlineValues(1, request, caller.token)).toEqual(values);
        expect(seen).toEqual([
            { handle: 1, uri: SYNCED, languageId: "typescript", version: 7, viewPort: CORE_RANGE, context },
        ]);
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });

        const detached = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await detached.provideInlineValues(1, request)).toBeNull();
    });
});

describe("LanguageFeaturesCustomer — workspace symbols", () => {
    it("registration, an unknown one and unregister; each change is announced", async () => {
        const h = setupAnswering({});
        const changed = vi.fn();
        h.customer.onProvidersChanged(changed);

        h.peer.notify("languages.registerWorkspaceSymbol", { handle: 3, supportsResolve: true });
        await flushMicrotasks();
        expect(h.customer.getWorkspaceSymbolProviders()).toEqual([{ handle: 3, supportsResolve: true }]);
        expect(changed).toHaveBeenCalledTimes(1);

        h.peer.notify("languages.registerWorkspaceSymbol", { handle: "bad" });
        await flushMicrotasks();
        expect(h.customer.getWorkspaceSymbolProviders()).toHaveLength(1);
        expect(changed).toHaveBeenCalledTimes(1);

        h.peer.notify("languages.unregister", { handle: 99 });
        await flushMicrotasks();
        expect(changed).toHaveBeenCalledTimes(1);

        h.peer.notify("languages.unregister", { handle: 3 });
        await flushMicrotasks();
        expect(h.customer.getWorkspaceSymbolProviders()).toEqual([]);
        expect(changed).toHaveBeenCalledTimes(2);
    });

    it("the host going away takes the providers, and says so even when only these were there", async () => {
        const h = setupAnswering({});
        const changed = vi.fn();
        h.peer.notify("languages.registerWorkspaceSymbol", { handle: 3, supportsResolve: false });
        await flushMicrotasks();
        h.customer.onProvidersChanged(changed);

        h.attachment.dispose();

        expect(h.customer.getWorkspaceSymbolProviders()).toEqual([]);
        expect(changed).toHaveBeenCalledTimes(1);
    });

    it("the query, the handle and the caller's token go over the wire", async () => {
        const answer = { cacheId: 2, symbols: [] };
        const h = setupAnswering({ "languages.provideWorkspaceSymbols": () => answer });
        const caller = new CancellationTokenSource();

        expect(await h.customer.provideWorkspaceSymbols(1, "foo", caller.token)).toEqual(answer);

        const call = h.sent.mock.calls.at(-1);
        expect(call?.[1]).toEqual({ handle: 1, query: "foo" });
        expect(call?.[2]).toMatchObject({ token: caller.token, timeoutMs: 126 });
    });

    it("resolve answers the location; a null answer stays null", async () => {
        const location = { uri: "file:///a.ts" };
        let answer: { location: typeof location } | null = { location };
        const h = setupAnswering({ "languages.resolveWorkspaceSymbol": () => answer });

        const caller = new CancellationTokenSource();
        expect(await h.customer.resolveWorkspaceSymbol(1, 2, 3, caller.token)).toEqual(location);
        expect(h.sent.mock.calls.at(-1)?.[1]).toEqual({ handle: 1, cacheId: 2, id: 3 });
        expect(h.sent.mock.calls.at(-1)?.[2]).toMatchObject({ token: caller.token });

        answer = null;
        expect(await h.customer.resolveWorkspaceSymbol(1, 2, 3)).toBeNull();
    });

    it("no host: an empty list, no location", async () => {
        const customer = new LanguageFeaturesCustomer(TIMEOUTS, () => true, undefined);
        expect(await customer.provideWorkspaceSymbols(1, "foo")).toEqual({ cacheId: 0, symbols: [] });
        expect(await customer.resolveWorkspaceSymbol(1, 2, 3)).toBeNull();
    });
});
