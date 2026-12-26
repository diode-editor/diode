import { afterEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { CancellationTokenSource } from "../../../base/common/cancellation.ts";
import { createRange } from "../../../editor/common/core/iRange.ts";
import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { DocumentRegistry, DocumentSyncTracker } from "./extHostDocuments.ts";
import { createLanguagesNamespace } from "./languagesNamespace.ts";
import { type IStubRpc, makeStubRpc } from "./testStubRpc.ts";
import { ExtensionOwner } from "./vscodeHostContext.ts";
import {
    InlayHint,
    InlayHintLabelPart,
    Location,
    MarkdownString,
    Position,
    Range,
    TextEdit,
    Uri,
} from "./vscodeTypes.ts";
import type { IWireInlayHintList, WireInlayHintCacheId } from "./wireTypes.ts";
import { WorkspaceConfigStore } from "./workspaceConfigStore.ts";

const URI = "file:///proj/main.ts";
const AT = { line: 0, character: 1 };
const DEFINITION = Uri.parse("file:///proj/def.ts");

function makeCtx(known: (id: string) => boolean = () => true) {
    const stub = makeStubRpc();
    const registry = new DocumentRegistry();
    const owner = new ExtensionOwner();
    const execute = vi.fn((_id: string, ..._args: unknown[]): Promise<unknown> => Promise.resolve("ignored"));
    const documentSync = new DocumentSyncTracker(registry, () => undefined);
    const { languages } = createLanguagesNamespace(
        {
            rpc: stub.rpc,
            registry,
            documentSync,
            configStore: new WorkspaceConfigStore(),
            disk: createNodeExtHostDisk(),
            owner,
        },
        {
            applyEdit: () => Promise.resolve(false),
            executeCommand: execute,
            hasCommand: (id) => Promise.resolve(known(id)),
        },
    );
    documentSync.open({ uri: URI, languageId: "typescript", version: 1, text: "abc\n" });
    return { stub, languages, owner, execute };
}

function hint(label: string | InlayHintLabelPart[] = "T", rest: Partial<InlayHint> = {}): vscode.InlayHint {
    return Object.assign(new InlayHint(new Position(0, 1), label), rest) as unknown as vscode.InlayHint;
}

function part(value: string, rest: Partial<InlayHintLabelPart> = {}): InlayHintLabelPart {
    return Object.assign(new InlayHintLabelPart(value), rest);
}

type Resolve = (hint: vscode.InlayHint, token: vscode.CancellationToken) => unknown;

function provider(hints: readonly unknown[], resolve?: Resolve): vscode.InlayHintsProvider {
    return {
        provideInlayHints: () => hints as vscode.InlayHint[],
        ...(resolve === undefined
            ? {}
            : { resolveInlayHint: (item, token) => resolve(item, token) as vscode.InlayHint }),
    };
}

const provide = (stub: IStubRpc, token?: CancellationTokenSource): Promise<unknown> =>
    stub.callRequest(
        "languages.provideInlayHints",
        { handle: 0, uri: URI, languageId: "typescript", version: 1, range: createRange(0, 0, 0, 3) },
        token?.token,
    );

async function provideList(stub: IStubRpc): Promise<IWireInlayHintList> {
    const list = (await provide(stub)) as IWireInlayHintList | null;
    if (list === null) throw new Error("no hints");
    return list;
}

const resolveHint = (stub: IStubRpc, cacheId: WireInlayHintCacheId, token?: CancellationTokenSource) =>
    stub.callRequest("languages.resolveInlayHint", { handle: 0, cacheId }, token?.token);

const runPart = (stub: IStubRpc, cacheId: WireInlayHintCacheId, index: number) =>
    stub.callRequest("languages.executeInlayHintCommand", { handle: 0, cacheId, part: index });

const release = (stub: IStubRpc, cacheId: number): void => {
    stub.fire("languages.releaseInlayHints", { handle: 0, cacheId });
};

afterEach(() => {
    vi.restoreAllMocks();
});

describe("languages.provideInlayHints — what crosses the wire", () => {
    it("[api:InlayHint.tooltip] [api:InlayHintLabelPart.tooltip] a string stays a string, markdown keeps its flags", async () => {
        const { stub, languages } = makeCtx();
        const markdown = new MarkdownString("**bold**", true);
        markdown.isTrusted = true;
        const wire = { value: "**bold**", isTrusted: true, supportThemeIcons: true };
        languages.registerInlayHintsProvider(
            "typescript",
            provider([
                hint([part("a", { tooltip: "*plain*" }), part("b", { tooltip: markdown })], { tooltip: markdown }),
                hint("T", { tooltip: "*plain*" }),
            ]),
        );
        expect((await provideList(stub)).hints).toStrictEqual([
            {
                cacheId: [1, 0],
                position: AT,
                label: [
                    { value: "a", tooltip: "*plain*" },
                    { value: "b", tooltip: wire },
                ],
                tooltip: wire,
            },
            { cacheId: [1, 1], position: AT, label: "T", tooltip: "*plain*" },
        ]);
    });

    it("[api:InlayHint.textEdits] the edits go in the core's form; one broken edit drops them all", async () => {
        const { stub, languages } = makeCtx();
        const edit = TextEdit.insert(new Position(0, 1), ": T");
        languages.registerInlayHintsProvider(
            "typescript",
            provider([
                hint("a", { textEdits: [edit] }),
                hint("b", { textEdits: [edit, { newText: "no range" } as TextEdit] }),
            ]),
        );
        const { hints } = await provideList(stub);
        expect(hints[0].textEdits).toEqual([{ range: createRange(0, 1, 0, 1), text: ": T" }]);
        expect(hints[1]).toStrictEqual({ cacheId: [1, 1], position: AT, label: "b" });
    });

    it("[api:InlayHintLabelPart.location] a Location goes, anything else is no location", async () => {
        const { stub, languages } = makeCtx();
        const location = new Location(DEFINITION, new Range(new Position(2, 0), new Position(2, 3)));
        languages.registerInlayHintsProvider(
            "typescript",
            provider([
                hint([
                    part("a", { location }),
                    part("b", { location: { uri: "file:///x", range: location.range } as unknown as Location }),
                    part("c", { location: { uri: DEFINITION } as unknown as Location }),
                ]),
            ]),
        );
        expect((await provideList(stub)).hints[0].label).toStrictEqual([
            { value: "a", location: { uri: DEFINITION.toString(), range: createRange(2, 0, 2, 3) } },
            { value: "b" },
            { value: "c" },
        ]);
    });

    it("[api:InlayHintLabelPart.command] the id and the title go, the arguments stay", async () => {
        const { stub, languages } = makeCtx();
        languages.registerInlayHintsProvider(
            "typescript",
            provider([hint([part("a", { command: { command: "run", title: "Run", arguments: [1] } })])]),
        );
        expect((await provideList(stub)).hints[0].label).toStrictEqual([
            { value: "a", command: { id: "run", title: "Run" } },
        ]);
    });

    it("a dropped hint does not shift the address of the next one; every answer has its own session", async () => {
        const { stub, languages } = makeCtx();
        languages.registerInlayHintsProvider("typescript", provider([null, hint(""), hint("kept")]));
        const first = await provideList(stub);
        const second = await provideList(stub);
        expect(first.hints.map((item) => item.cacheId)).toEqual([[first.cacheId, 2]]);
        expect(second.hints.map((item) => item.cacheId)).toEqual([[second.cacheId, 2]]);
        expect(second.cacheId).not.toBe(first.cacheId);
    });

    it("cancelled by the time of the answer: null and no session to leak", async () => {
        const { stub, languages } = makeCtx();
        const source = new CancellationTokenSource();
        const resolve = vi.fn();
        languages.registerInlayHintsProvider("typescript", {
            provideInlayHints: () => {
                source.cancel();
                return [hint()];
            },
            resolveInlayHint: resolve,
        });
        expect(await provide(stub, source)).toBeNull();
        await resolveHint(stub, [1, 0]);
        expect(resolve).not.toHaveBeenCalled();
    });
});

describe("languages.provideInlayHints — nothing to show", () => {
    it("only dropped hints: null, and no session is left", async () => {
        const { stub, languages } = makeCtx();
        const resolve = vi.fn();
        languages.registerInlayHintsProvider("typescript", provider([hint("")], resolve));
        expect(await provide(stub)).toBeNull();
        await resolveHint(stub, [1, 0]);
        expect(resolve).not.toHaveBeenCalled();
    });
});

describe("registration", () => {
    it("a provider with resolveInlayHint declares it, one without does not", () => {
        const { stub, languages } = makeCtx();
        languages.registerInlayHintsProvider(
            "typescript",
            provider([], () => undefined),
        );
        languages.registerInlayHintsProvider("typescript", provider([]));
        const [first, second] = stub.notifies.filter((n) => n.method === "languages.register");
        expect(first.params).toMatchObject({ kind: "inlayHints", hasResolve: true });
        expect(second.params).not.toHaveProperty("hasResolve");
    });
});

describe("languages.resolveInlayHint", () => {
    it("[api:InlayHintsProvider.resolveInlayHint] asks with the original hint, answers label, tooltip and edits", async () => {
        const { stub, languages } = makeCtx();
        const original = hint();
        const resolve = vi.fn((item: vscode.InlayHint) => {
            item.tooltip = "late";
            item.textEdits = [TextEdit.insert(new Position(0, 1), ": T") as unknown as vscode.TextEdit];
            return item;
        });
        languages.registerInlayHintsProvider("typescript", provider([original], resolve));
        const { hints } = await provideList(stub);
        expect(await resolveHint(stub, hints[0].cacheId)).toStrictEqual({
            label: "T",
            tooltip: "late",
            textEdits: [{ range: createRange(0, 1, 0, 1), text: ": T" }],
        });
        expect(resolve.mock.calls[0][0]).toBe(original);
    });

    it.each([
        ["nothing", undefined],
        ["null", null],
        ["an empty label", hint("")],
        ["only empty parts", hint([part("")])],
    ])("%s is null, the original stays", async (_name, answer) => {
        const { stub, languages, execute } = makeCtx();
        languages.registerInlayHintsProvider(
            "typescript",
            provider([hint([part("a", { command: { command: "run", title: "Run" } })])], () => answer),
        );
        const { hints } = await provideList(stub);
        expect(await resolveHint(stub, hints[0].cacheId)).toBeNull();
        await runPart(stub, hints[0].cacheId, 0);
        expect(execute).toHaveBeenCalledWith("run");
    });

    it("a provider without a resolve is null", async () => {
        const { stub, languages } = makeCtx();
        languages.registerInlayHintsProvider("typescript", provider([hint()]));
        const { hints } = await provideList(stub);
        expect(await resolveHint(stub, hints[0].cacheId)).toBeNull();
    });

    it("a failure is logged with its extension and rejects: the core will ask again", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { stub, languages, owner } = makeCtx();
        owner.runAs("pub.hints", () =>
            languages.registerInlayHintsProvider(
                "typescript",
                provider([hint()], () => Promise.reject(new Error("resolve exploded"))),
            ),
        );
        const { hints } = await provideList(stub);
        await expect(resolveHint(stub, hints[0].cacheId)).rejects.toThrow("resolve exploded");
        expect(error.mock.calls).toEqual([
            [expect.stringContaining("[ext-host] [pub.hints] resolveInlayHint failed: Error: resolve exploded")],
        ]);
    });

    it("the token reaches the provider; cancelled or released meanwhile: null, the original stays", async () => {
        const { stub, languages, execute } = makeCtx();
        const source = new CancellationTokenSource();
        let seen: vscode.CancellationToken | undefined;
        let meanwhile = (): void => {
            source.cancel();
        };
        languages.registerInlayHintsProvider(
            "typescript",
            provider([hint([part("a", { command: { command: "old", title: "" } })])], (_item, token) => {
                seen = token;
                meanwhile();
                return hint([part("a", { command: { command: "new", title: "" } })]);
            }),
        );
        const { cacheId, hints } = await provideList(stub);
        expect(await resolveHint(stub, hints[0].cacheId, source)).toBeNull();
        expect(seen?.isCancellationRequested).toBe(true);
        await runPart(stub, hints[0].cacheId, 0);
        expect(execute).toHaveBeenCalledWith("old");

        meanwhile = () => {
            release(stub, cacheId);
        };
        expect(await resolveHint(stub, hints[0].cacheId)).toBeNull();
    });

    it("an unknown handle, session or index, a slot of a dropped hint: null without a call", async () => {
        const { stub, languages } = makeCtx();
        const resolve = vi.fn(() => hint());
        languages.registerInlayHintsProvider("typescript", provider([null, hint()], resolve));
        const { cacheId } = await provideList(stub);
        expect(await resolveHint(stub, [cacheId, 0])).toBeNull();
        expect(await resolveHint(stub, [cacheId, 7])).toBeNull();
        expect(await resolveHint(stub, [cacheId + 1, 1])).toBeNull();
        const request = "languages.resolveInlayHint";
        expect(await stub.callRequest(request, { handle: 9, cacheId: [cacheId, 1] })).toBeNull();
        expect(await stub.callRequest(request, { cacheId: [cacheId, 1] })).toBeNull();
        expect(await stub.callRequest(request, { handle: 0 })).toBeNull();
        expect(resolve).not.toHaveBeenCalled();
    });
});

describe("languages.releaseInlayHints", () => {
    it("frees its session only", async () => {
        const { stub, languages } = makeCtx();
        languages.registerInlayHintsProvider(
            "typescript",
            provider([hint()], (item) => item),
        );
        const first = await provideList(stub);
        const second = await provideList(stub);
        release(stub, first.cacheId);
        expect(await resolveHint(stub, first.hints[0].cacheId)).toBeNull();
        expect(await resolveHint(stub, second.hints[0].cacheId)).toEqual({ label: "T" });
    });

    it("a provider that is gone does not throw; disposing the provider frees its sessions", async () => {
        const { stub, languages } = makeCtx();
        expect(() => {
            stub.fire("languages.releaseInlayHints", { handle: 9, cacheId: 1 });
        }).not.toThrow();
        const registration = languages.registerInlayHintsProvider(
            "typescript",
            provider([hint()], (item) => item),
        );
        const { hints } = await provideList(stub);
        registration.dispose();
        expect(await resolveHint(stub, hints[0].cacheId)).toBeNull();
    });
});

describe("languages.executeInlayHintCommand", () => {
    it("runs the command of the part with the extension's very objects; empty parts do not count", async () => {
        const { stub, languages, execute } = makeCtx();
        const opaque = { notJson: new Map([[1, 2]]) };
        languages.registerInlayHintsProvider(
            "typescript",
            provider([
                hint([
                    part("a", { command: { command: "first", title: "" } }),
                    part(""),
                    part("b", { command: { command: "run", title: "Run", arguments: [DEFINITION, opaque] } }),
                ]),
            ]),
        );
        const { hints } = await provideList(stub);
        expect(hints[0].label[1]).toMatchObject({ value: "b" });
        expect(await runPart(stub, hints[0].cacheId, 1)).toBeUndefined();
        expect(execute).toHaveBeenCalledOnce();
        const [id, ...args] = execute.mock.calls[0];
        expect(id).toBe("run");
        expect(args[0]).toBe(DEFINITION);
        expect(args[1]).toBe(opaque);
    });

    it("runs what the resolve answered, even a new object; the provider's own array is left alone", async () => {
        const { stub, languages, execute } = makeCtx();
        const original = hint([part("a")]);
        const answer = [original];
        const argument = {};
        languages.registerInlayHintsProvider(
            "typescript",
            provider(answer, () =>
                hint([part("a", { command: { command: "resolved", title: "", arguments: [argument] } })]),
            ),
        );
        const { hints } = await provideList(stub);
        await resolveHint(stub, hints[0].cacheId);
        await runPart(stub, hints[0].cacheId, 0);
        expect(execute.mock.calls[0][0]).toBe("resolved");
        expect(execute.mock.calls[0][1]).toBe(argument);
        expect(answer[0]).toBe(original);
    });

    it("the failure of the command and an unknown command reject", async () => {
        const { stub, languages, execute } = makeCtx((id) => id !== "missing");
        execute.mockRejectedValueOnce(new Error("command exploded"));
        languages.registerInlayHintsProvider(
            "typescript",
            provider([
                hint([
                    part("a", { command: { command: "boom", title: "" } }),
                    part("b", { command: { command: "missing", title: "" } }),
                ]),
            ]),
        );
        const { hints } = await provideList(stub);
        await expect(runPart(stub, hints[0].cacheId, 0)).rejects.toThrow("command exploded");
        await expect(runPart(stub, hints[0].cacheId, 1)).rejects.toThrow("command 'missing' not found");
    });

    it("no command, a string label, no such part or provider, a released session: nothing runs", async () => {
        const { stub, languages, execute } = makeCtx();
        languages.registerInlayHintsProvider(
            "typescript",
            provider([
                hint("T"),
                hint([
                    part("a"),
                    part("b", { command: { command: "run", title: "" } }),
                    part("c", { command: null as unknown as undefined }),
                ]),
            ]),
        );
        const { cacheId } = await provideList(stub);
        await runPart(stub, [cacheId, 0], 0);
        await runPart(stub, [cacheId, 1], 0);
        await runPart(stub, [cacheId, 1], 2);
        await runPart(stub, [cacheId, 1], 5);
        await stub.callRequest("languages.executeInlayHintCommand", { handle: 9, cacheId: [cacheId, 1], part: 1 });
        release(stub, cacheId);
        await runPart(stub, [cacheId, 1], 1);
        expect(execute).not.toHaveBeenCalled();
    });
});
