import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { createApiCommands, type IApiCommandsDeps } from "./apiCommands.ts";
import { DocumentLink, Position, Range, Selection, SnippetString, Uri } from "./vscodeTypes.ts";

function setup(): { open: (...args: unknown[]) => Promise<unknown>; deps: IApiCommandsDeps } {
    const deps: IApiCommandsDeps = {
        showTextDocument: vi.fn(() => Promise.resolve({})),
        openExternal: vi.fn(() => Promise.resolve(true)),
        referenceDocument: vi.fn(() =>
            Promise.resolve({ document: {} as vscode.TextDocument, dispose: () => undefined }),
        ),
        executeCompletionItemProvider: vi.fn(() => Promise.resolve({ items: [] })),
        executeCodeActionProvider: vi.fn(() => Promise.resolve([])),
        executeHoverProvider: vi.fn(() => Promise.resolve([])),
        executeDocumentSymbolProvider: vi.fn(() => Promise.resolve([])),
        getActiveTextEditor: () => undefined,
        executeHostCommand: vi.fn(() => Promise.resolve(undefined)),
    };
    const handler = createApiCommands(deps).get("vscode.open");
    if (handler === undefined) throw new Error("vscode.open is not registered");
    return { open: async (...args) => handler(...args), deps };
}

describe("apiCommands — vscode.open", () => {
    it("file Uri goes to showTextDocument without options and resolves with no value", async () => {
        const { open, deps } = setup();
        const uri = Uri.file("/ws/greet_test.go");

        await expect(open(uri)).resolves.toBeUndefined();

        expect(deps.showTextDocument).toHaveBeenCalledWith(uri, undefined);
        expect(deps.openExternal).not.toHaveBeenCalled();
    });

    it("a numeric column becomes the viewColumn option, an options object is passed as is", async () => {
        const { open, deps } = setup();
        const uri = Uri.file("/ws/a.go");
        const options: vscode.TextDocumentShowOptions = { preserveFocus: true };

        await open(uri, 2);
        await open(uri, options, "label");

        expect(deps.showTextDocument).toHaveBeenNthCalledWith(1, uri, { viewColumn: 2 });
        expect(deps.showTextDocument).toHaveBeenNthCalledWith(2, uri, options);
    });

    it("null instead of a column means 'no column', as upstream", async () => {
        const { open, deps } = setup();
        const uri = Uri.file("/ws/a.go");

        await open(uri, null);

        expect(deps.showTextDocument).toHaveBeenCalledWith(uri, undefined);
    });

    it("http(s), as a string and as a Uri, goes to the system handler, not the editor", async () => {
        const { open, deps } = setup();

        await open("https://github.com/golang/tools/releases");
        await open(Uri.parse("http://example.com/x"), 1);

        expect(deps.openExternal).toHaveBeenCalledTimes(2);
        expect(vi.mocked(deps.openExternal).mock.calls[0][0].toString(true)).toBe(
            "https://github.com/golang/tools/releases",
        );
        expect(vi.mocked(deps.openExternal).mock.calls[1][0].authority).toBe("example.com");
        expect(deps.showTextDocument).not.toHaveBeenCalled();
    });

    it("command: silently does nothing, commands are not executed from here", async () => {
        const { open, deps } = setup();

        await expect(open(Uri.parse("command:workbench.action.quit"))).resolves.toBeUndefined();

        expect(deps.showTextDocument).not.toHaveBeenCalled();
        expect(deps.openExternal).not.toHaveBeenCalled();
    });

    it("invalid arguments reject with the upstream text, nothing is opened", async () => {
        const { open, deps } = setup();
        const uri = Uri.file("/ws/a.go");

        await expect(open("file:///ws/a.go")).rejects.toThrow(
            "Invalid argument 'uriOrString' when running 'vscode.open', received: file:///ws/a.go ",
        );
        await expect(open({ path: "/a" })).rejects.toThrow(
            `Invalid argument 'uriOrString' when running 'vscode.open', received: {\n\t"path": "/a"\n} `,
        );
        await expect(open(uri, "beside")).rejects.toThrow(
            "Invalid argument 'columnOrOptions' when running 'vscode.open', received: beside ",
        );
        await expect(open(uri, undefined, 7)).rejects.toThrow(
            "Invalid argument 'label' when running 'vscode.open', received: 7 ",
        );
        expect(deps.showTextDocument).not.toHaveBeenCalled();
    });

    it("as a string only a leading http(s): http:// is accepted, https: in the middle and a non-string with an http toString are not", async () => {
        const { open, deps } = setup();

        await open("http://example.com/x");
        await expect(open("file:///ws/https:x")).rejects.toThrow("Invalid argument 'uriOrString'");
        await expect(open({ toString: () => "https://example.com" })).rejects.toThrow("Invalid argument 'uriOrString'");

        expect(deps.openExternal).toHaveBeenCalledTimes(1);
        expect(vi.mocked(deps.openExternal).mock.calls[0][0].scheme).toBe("http");
    });
});

describe("apiCommands — editor.action.insertSnippet", () => {
    function run(editor: vscode.TextEditor | undefined): (...args: unknown[]) => Promise<unknown> {
        const deps: IApiCommandsDeps = {
            showTextDocument: vi.fn(() => Promise.resolve({})),
            openExternal: vi.fn(() => Promise.resolve(true)),
            referenceDocument: vi.fn(() =>
                Promise.resolve({ document: {} as vscode.TextDocument, dispose: () => undefined }),
            ),
            executeCompletionItemProvider: vi.fn(() => Promise.resolve({ items: [] })),
            executeCodeActionProvider: vi.fn(() => Promise.resolve([])),
            executeHoverProvider: vi.fn(() => Promise.resolve([])),
            executeDocumentSymbolProvider: vi.fn(() => Promise.resolve([])),
            getActiveTextEditor: () => editor,
            executeHostCommand: vi.fn(() => Promise.resolve(undefined)),
        };
        const handler = createApiCommands(deps).get("editor.action.insertSnippet");
        if (handler === undefined) throw new Error("editor.action.insertSnippet is not registered");
        return async (...args) => handler(...args);
    }

    it("[api:commands.executeCommand] hands an inline snippet to the active editor", async () => {
        const insertSnippet = vi.fn(() => Promise.resolve(true));
        const call = run({ insertSnippet } as unknown as vscode.TextEditor);

        await expect(call({ snippet: "[$TM_SELECTED_TEXT$0](url)" })).resolves.toBeUndefined();

        expect(insertSnippet).toHaveBeenCalledTimes(1);
        expect(insertSnippet.mock.calls[0]).toStrictEqual([new SnippetString("[$TM_SELECTED_TEXT$0](url)")]);
    });

    it("does nothing without an inline snippet: a lookup by langId and name has no contributed snippets", async () => {
        const insertSnippet = vi.fn(() => Promise.resolve(true));
        const call = run({ insertSnippet } as unknown as vscode.TextEditor);

        await call({ langId: "markdown", name: "x" });
        await call();

        expect(insertSnippet).not.toHaveBeenCalled();
    });

    it("does nothing without an active editor", async () => {
        await expect(run(undefined)({ snippet: "x" })).resolves.toBeUndefined();
    });
});

describe("apiCommands — vscode.execute*", () => {
    const uri = Uri.file("/ws/a.json");
    const doc = {} as vscode.TextDocument;
    const released = vi.fn();

    beforeEach(() => {
        released.mockClear();
    });

    function run(id: string): { call: (...args: unknown[]) => Promise<unknown>; deps: IApiCommandsDeps } {
        const deps: IApiCommandsDeps = {
            showTextDocument: vi.fn(() => Promise.resolve({})),
            openExternal: vi.fn(() => Promise.resolve(true)),
            referenceDocument: vi.fn(() => Promise.resolve({ document: doc, dispose: released })),
            executeCompletionItemProvider: vi.fn(() => Promise.resolve({ items: [] })),
            executeCodeActionProvider: vi.fn(() => Promise.resolve([])),
            executeHoverProvider: vi.fn(() => Promise.resolve([])),
            executeDocumentSymbolProvider: vi.fn(() => Promise.resolve([])),
            getActiveTextEditor: () => undefined,
            executeHostCommand: vi.fn(() => Promise.resolve(undefined)),
        };
        const handler = createApiCommands(deps).get(id);
        if (handler === undefined) throw new Error(`${id} is not registered`);
        return { call: async (...args) => handler(...args), deps };
    }

    it("[api:commands.executeCommand] vscode.executeCompletionItemProvider opens the document and passes the arguments", async () => {
        const { call, deps } = run("vscode.executeCompletionItemProvider");
        const position = new Position(1, 2);

        await expect(call(uri, position, ".", 3)).resolves.toEqual({ items: [] });
        await call(uri, position, null, null);

        expect(deps.referenceDocument).toHaveBeenCalledWith(uri);
        expect(deps.executeCompletionItemProvider).toHaveBeenNthCalledWith(1, doc, position, ".", 3);
        expect(deps.executeCompletionItemProvider).toHaveBeenNthCalledWith(2, doc, position, undefined, undefined);
        expect(released).toHaveBeenCalledTimes(2);
    });

    it("vscode.executeCodeActionProvider opens the document and passes the arguments, a Selection is a Range", async () => {
        const { call, deps } = run("vscode.executeCodeActionProvider");
        const range = new Range(0, 0, 0, 5);
        const selection = new Selection(0, 0, 0, 1);

        await expect(call(uri, range, "quickfix", 2)).resolves.toEqual([]);
        await call(uri, selection);

        expect(deps.referenceDocument).toHaveBeenCalledWith(uri);
        expect(deps.executeCodeActionProvider).toHaveBeenNthCalledWith(1, doc, range, "quickfix", 2);
        expect(deps.executeCodeActionProvider).toHaveBeenNthCalledWith(2, doc, selection, undefined, undefined);
        expect(released).toHaveBeenCalledTimes(2);
    });

    it.each(["vscode.executeHoverProvider", "vscode.experimental.executeHoverProvider_recursive"])(
        "[api:commands.executeCommand] %s opens the document and passes the position",
        async (id) => {
            const { call, deps } = run(id);
            const position = new Position(1, 2);

            await expect(call(uri, position)).resolves.toEqual([]);

            expect(deps.referenceDocument).toHaveBeenCalledWith(uri);
            expect(deps.executeHoverProvider).toHaveBeenCalledWith(doc, position);
            expect(released).toHaveBeenCalledTimes(1);
        },
    );

    it("the document is released after the providers are done, a failing provider too", async () => {
        const { call, deps } = run("vscode.executeHoverProvider");
        let releasedWhileRunning = true;
        vi.mocked(deps.executeHoverProvider).mockImplementation(() => {
            releasedWhileRunning = released.mock.calls.length > 0;
            return Promise.reject(new Error("provider failed"));
        });

        await expect(call(uri, new Position(0, 0))).rejects.toThrow("provider failed");

        expect(releasedWhileRunning).toBe(false);
        expect(released).toHaveBeenCalledTimes(1);
    });

    it("vscode.executeLinkProvider asks the core's _executeLinkProvider and answers DocumentLinks", async () => {
        const { call, deps } = run("vscode.executeLinkProvider");
        vi.mocked(deps.executeHostCommand).mockResolvedValue([
            { range: { start: { line: 0, character: 4 }, end: { line: 0, character: 11 } }, tooltip: "one" },
            {
                range: { start: { line: 1, character: 0 }, end: { line: 1, character: 21 } },
                target: "https://example.com/x",
            },
        ]);

        const links = (await call(uri, 2)) as vscode.DocumentLink[];

        expect(deps.executeHostCommand).toHaveBeenCalledWith("_executeLinkProvider", [uri, 2]);
        expect(links.map((link) => link instanceof DocumentLink)).toEqual([true, true]);
        expect(links[0].range).toEqual(new Range(0, 4, 0, 11));
        expect(links[0].target).toBeUndefined();
        expect(links[0].tooltip).toBe("one");
        expect(links[1].range).toEqual(new Range(1, 0, 1, 21));
        expect(links[1].target?.toString()).toBe("https://example.com/x");
        expect(deps.referenceDocument).not.toHaveBeenCalled();
    });

    it("vscode.executeLinkProvider drops a target that does not parse, as upstream, and keeps the link", async () => {
        const { call, deps } = run("vscode.executeLinkProvider");
        const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };
        vi.mocked(deps.executeHostCommand).mockResolvedValue([{ range, target: "no scheme" }]);

        const links = (await call(uri)) as vscode.DocumentLink[];

        expect(deps.executeHostCommand).toHaveBeenCalledWith("_executeLinkProvider", [uri, undefined]);
        expect(links).toHaveLength(1);
        expect(links[0].target).toBeUndefined();
    });

    it.each([
        ["vscode.executeLinkProvider", ["nope"], "uri", "nope"],
        ["vscode.executeLinkProvider", [uri, "x"], "linkResolveCount", "x"],
        ["vscode.executeCompletionItemProvider", ["nope"], "uri", "nope"],
        ["vscode.executeCompletionItemProvider", [uri, 1], "position", "1"],
        ["vscode.executeCompletionItemProvider", [uri, new Position(0, 0), 1], "triggerCharacter", "1"],
        ["vscode.executeCompletionItemProvider", [uri, new Position(0, 0), ".", "x"], "itemResolveCount", "x"],
        ["vscode.executeCodeActionProvider", ["nope"], "uri", "nope"],
        ["vscode.executeCodeActionProvider", [uri, 1], "rangeOrSelection", "1"],
        ["vscode.executeCodeActionProvider", [uri, new Range(0, 0, 0, 1), 1], "kind", "1"],
        ["vscode.executeCodeActionProvider", [uri, new Range(0, 0, 0, 1), "k", "x"], "itemResolveCount", "x"],
        ["vscode.executeHoverProvider", ["nope"], "uri", "nope"],
        [
            "vscode.executeHoverProvider",
            [uri, { line: 0, character: 0 }],
            "position",
            '{\n\t"line": 0,\n\t"character": 0\n}',
        ],
        ["vscode.experimental.executeHoverProvider_recursive", [uri, 1], "position", "1"],
        ["vscode.executeDocumentSymbolProvider", ["nope"], "uri", "nope"],
    ])("%s refuses a bad argument %#", async (id, args, name, received) => {
        const { call, deps } = run(id);

        await expect(call(...args)).rejects.toThrow(
            `Invalid argument '${name}' when running '${id}', received: ${received} `,
        );
        expect(deps.referenceDocument).not.toHaveBeenCalled();
    });
});

describe("apiCommands — vscode.diff", () => {
    function setupDiff(): { diff: (...args: unknown[]) => Promise<unknown>; deps: IApiCommandsDeps } {
        const deps: IApiCommandsDeps = {
            showTextDocument: vi.fn(() => Promise.resolve({})),
            openExternal: vi.fn(() => Promise.resolve(true)),
            referenceDocument: vi.fn(() =>
                Promise.resolve({ document: {} as vscode.TextDocument, dispose: () => undefined }),
            ),
            executeCompletionItemProvider: vi.fn(() => Promise.resolve({ items: [] })),
            executeCodeActionProvider: vi.fn(() => Promise.resolve([])),
            executeHoverProvider: vi.fn(() => Promise.resolve([])),
            executeDocumentSymbolProvider: vi.fn(() => Promise.resolve([])),
            getActiveTextEditor: () => undefined,
            executeHostCommand: vi.fn(() => Promise.resolve("host result")),
        };
        const handler = createApiCommands(deps).get("vscode.diff");
        if (handler === undefined) throw new Error("vscode.diff is not registered");
        return { diff: async (...args) => handler(...args), deps };
    }

    const left = Uri.parse("sc:a");
    const right = Uri.parse("sc:b");

    it("[api:commands.executeCommand] valid arguments go to the core's vscode.diff as is, the result is void", async () => {
        const { diff, deps } = setupDiff();
        const options = { selection: new Range(new Position(1, 1), new Position(1, 2)) };

        await expect(diff(left, right)).resolves.toBeUndefined();
        await expect(diff(left, right, "Title", options)).resolves.toBeUndefined();
        await expect(diff(left, right, null, undefined)).resolves.toBeUndefined();

        expect(vi.mocked(deps.executeHostCommand).mock.calls).toEqual([
            ["vscode.diff", [left, right]],
            ["vscode.diff", [left, right, "Title", options]],
            ["vscode.diff", [left, right, null, undefined]],
        ]);
    });

    it.each([
        [[], "left", "undefined"],
        [[1, 2, 3], "left", "1"],
        [[left, "sc:b"], "right", "sc:b"],
        [[left, right, 3], "title", "3"],
        // Unlike vscode.open, a bare column is refused, as upstream.
        [[left, right, "Title", 2], "columnOrOptions", "2"],
    ])("[api:commands.executeCommand] refuses a bad argument %#, nothing is opened", async (args, name, received) => {
        const { diff, deps } = setupDiff();

        await expect(diff(...args)).rejects.toThrow(
            `Invalid argument '${name}' when running 'vscode.diff', received: ${received} `,
        );
        expect(deps.executeHostCommand).not.toHaveBeenCalled();
    });
});
