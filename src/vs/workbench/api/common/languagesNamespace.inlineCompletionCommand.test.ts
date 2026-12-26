import { afterEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { flushMicrotasks } from "../../../../TestUtils/timing.ts";
import { CancellationTokenSource } from "../../../base/common/cancellation.ts";
import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { DocumentRegistry, DocumentSyncTracker } from "./extHostDocuments.ts";
import { createLanguagesNamespace } from "./languagesNamespace.ts";
import { type IStubRpc, makeStubRpc } from "./testStubRpc.ts";
import { ExtensionOwner, type IVscodeHostContext } from "./vscodeHostContext.ts";
import { InlineCompletionItem } from "./vscodeTypes.ts";
import { WorkspaceConfigStore } from "./workspaceConfigStore.ts";

const URI = "file:///proj/main.ts";

interface IContext {
    readonly stub: IStubRpc;
    readonly execute: ReturnType<typeof vi.fn>;
    /** Returns the registration of a provider that answers with `answer()`. */
    provider(answer: () => unknown, extensionId?: string): vscode.Disposable;
}

function makeCtx(known: (id: string) => boolean = () => true): IContext {
    const stub = makeStubRpc();
    const registry = new DocumentRegistry();
    const owner = new ExtensionOwner();
    const ctx: IVscodeHostContext = {
        rpc: stub.rpc,
        registry,
        documentSync: new DocumentSyncTracker(registry, () => undefined),
        configStore: new WorkspaceConfigStore(),
        disk: createNodeExtHostDisk(),
        owner,
    };
    const execute = vi.fn((_id: string, ..._args: unknown[]): Promise<unknown> => Promise.resolve(undefined));
    const { languages } = createLanguagesNamespace(ctx, {
        applyEdit: () => Promise.resolve(false),
        executeCommand: execute,
        hasCommand: (id) => Promise.resolve(known(id)),
    });
    ctx.documentSync.open({ uri: URI, languageId: "typescript", version: 1, text: "he\n" });
    return {
        stub,
        execute,
        provider: (answer, extensionId) => {
            const register = (): vscode.Disposable =>
                languages.registerInlineCompletionItemProvider("typescript", {
                    provideInlineCompletionItems: () => answer() as vscode.InlineCompletionItem[],
                });
            return extensionId === undefined ? register() : owner.runAs(extensionId, register);
        },
    };
}

function item(insertText: string, command?: vscode.Command): InlineCompletionItem {
    return new InlineCompletionItem(insertText, undefined, command);
}

interface IWireItem {
    readonly insertText: string;
    readonly commandId?: readonly [number, number];
}

async function provide(stub: IStubRpc, handles: readonly number[] = [0], source?: CancellationTokenSource) {
    const params = { handles, uri: URI, languageId: "typescript", version: 1, line: 0, character: 2, triggerKind: 1 };
    return (await stub.callRequest("languages.provideInlineCompletions", params, source?.token)) as IWireItem[][];
}

async function run(stub: IStubRpc, { commandId }: IWireItem): Promise<void> {
    if (commandId === undefined) throw new Error("no command");
    stub.fire("languages.executeInlineCompletionCommand", { commandId });
    await flushMicrotasks();
}

function release(stub: IStubRpc, { commandId }: IWireItem): void {
    if (commandId === undefined) throw new Error("no command");
    stub.fire("languages.releaseInlineCompletions", { cacheId: commandId[0] });
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("inline completion commands in the ext host", () => {
    it("[api:InlineCompletionItem.command] the wire has only an address, the command gets the extension's own object", async () => {
        const { stub, execute, provider } = makeCtx();
        const argument = { id: 42, notJson: new Map([[1, 2]]) };
        provider(() => [
            item("plain"),
            null,
            item("hello()", { command: "demo.accepted", title: "", arguments: [argument, "x"] }),
            item("other", { command: "demo.other", title: "" }),
        ]);

        const [items] = await provide(stub);
        expect(items.map(({ insertText }) => insertText)).toEqual(["plain", "hello()", "other"]);
        expect(items[0]).toStrictEqual({ insertText: "plain" });
        expect(Object.keys(items[1])).toEqual(["insertText", "commandId"]);
        expect(execute).not.toHaveBeenCalled();

        await run(stub, items[1]);
        expect(execute.mock.calls).toEqual([["demo.accepted", argument, "x"]]);
        expect(execute.mock.calls[0][1]).toBe(argument);

        await run(stub, items[2]);
        expect(execute.mock.calls.slice(1)).toEqual([["demo.other"]]);
    });

    it("a released answer has nothing to run; the other answers stay, of the same request too", async () => {
        const { stub, execute, provider } = makeCtx();
        provider(() => [item("a", { command: "a", title: "" })]);
        provider(() => [item("b", { command: "b", title: "" })]);
        const [[a], [b]] = await provide(stub, [0, 1]);
        const [[later]] = await provide(stub);

        release(stub, a);
        await run(stub, a);
        expect(execute).not.toHaveBeenCalled();

        await run(stub, b);
        await run(stub, later);
        expect(execute.mock.calls).toEqual([["b"], ["a"]]);
    });

    it("a release right after the run does not stop the command", async () => {
        const { stub, execute, provider } = makeCtx();
        provider(() => [item("a", { command: "a", title: "" })]);
        const [[a]] = await provide(stub);
        const running = run(stub, a);
        release(stub, a);
        await running;
        expect(execute.mock.calls).toEqual([["a"]]);
    });

    it("a suggestion on the screen outlives its provider", async () => {
        const { stub, execute, provider } = makeCtx();
        const registration = provider(() => [item("a", { command: "a", title: "" })]);
        const [[a]] = await provide(stub);
        registration.dispose();
        await run(stub, a);
        expect(execute.mock.calls).toEqual([["a"]]);
    });

    it("a request cancelled while the provider was thinking leaves nothing behind", async () => {
        const { stub, execute, provider } = makeCtx();
        const source = new CancellationTokenSource();
        provider(() => [item("a", { command: "a", title: "" })]);
        provider(() => {
            source.cancel();
            return [];
        });
        const [[a]] = await provide(stub, [0, 1], source);
        await run(stub, a);
        expect(execute).not.toHaveBeenCalled();
    });

    it("an unknown command is logged with the extension and is not run", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { stub, execute, provider } = makeCtx(() => false);
        provider(() => [item("a", { command: "missing", title: "" })], "acme.ai");
        const [[a]] = await provide(stub);
        await run(stub, a);
        expect(execute).not.toHaveBeenCalled();
        expect(error.mock.calls).toEqual([
            [
                expect.stringContaining(
                    `[ext-host] [acme.ai] inline completion command "missing" failed: Error: command 'missing' not found`,
                ),
            ],
        ]);
    });

    it("a failing command is logged, the next one runs", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { stub, execute, provider } = makeCtx();
        execute.mockRejectedValueOnce(new Error("boom"));
        provider(() => [item("a", { command: "a", title: "" })]);
        const [[a]] = await provide(stub);
        await run(stub, a);
        expect(error.mock.calls).toEqual([
            [expect.stringContaining(`[ext-host] inline completion command "a" failed: Error: boom`)],
        ]);
        await run(stub, a);
        expect(execute).toHaveBeenCalledTimes(2);
    });
});
