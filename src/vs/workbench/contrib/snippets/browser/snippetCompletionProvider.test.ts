import { describe, expect, it, vi } from "vitest";

import { Uri } from "../../../../base/common/uri.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import {
    CompletionItemInsertTextRule,
    type ICoreCompletionItem,
} from "../../../../editor/common/languages/iCompletionSource.ts";
import type { ILanguageConfigurationService } from "../../../../editor/common/languages/iLanguageConfigurationService.ts";
import {
    EMPTY_LANGUAGE_CONFIGURATION,
    type IResolvedLanguageConfiguration,
} from "../../../../editor/common/languages/languageConfiguration.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import type { IEditorService } from "../../../services/editor/common/editorService.ts";

import { SnippetCompletionProvider } from "./snippetCompletionProvider.ts";
import { Snippet, SnippetSource } from "./snippetsFile.ts";

function snippet(
    prefix: string,
    extra: { name?: string; description?: string; body?: string; snippetSource?: SnippetSource } = {},
): Snippet {
    const name = extra.name ?? `${prefix} name`;
    return new Snippet(
        false,
        [],
        name,
        prefix,
        extra.description ?? "",
        extra.body ?? `${prefix}$0`,
        "Ext",
        extra.snippetSource ?? SnippetSource.Extension,
        `s/${name}`,
    );
}

interface ISetup {
    readonly provider: SnippetCompletionProvider;
    readonly getSnippets: ReturnType<typeof vi.fn>;
    /** The items for the caret at `|` in `text` (one line). */
    items(text: string, languageId?: string): Promise<readonly ICoreCompletionItem[]>;
}

function setup(
    snippets: readonly Snippet[],
    configuration?: Partial<IResolvedLanguageConfiguration>,
    uri = Uri.file("/p/a.ts"),
): ISetup {
    let line = "";
    const editor = {
        uri,
        viewState: { document: { getLineContent: () => line } },
    } as unknown as TextEditorPane;
    const editors = { getActiveEditor: () => editor } as unknown as IEditorService;
    const configurations = {
        get: () => (configuration === undefined ? undefined : { ...EMPTY_LANGUAGE_CONFIGURATION, ...configuration }),
    } as unknown as ILanguageConfigurationService;
    const getSnippets = vi.fn(() => Promise.resolve([...snippets]));
    const provider = new SnippetCompletionProvider({ getSnippets }, editors, configurations);
    return {
        provider,
        getSnippets,
        items: async (text, languageId = "typescript") => {
            const character = text.indexOf("|");
            line = text.replace("|", "");
            const result = await provider.provideCompletionItems({
                uri: uri.toString(),
                languageId,
                versionId: 1,
                line: 3,
                character,
            });
            expect(result.isIncomplete).toBe(false);
            return result.items;
        },
    };
}

function ranges(items: readonly ICoreCompletionItem[]): Record<string, unknown> {
    return Object.fromEntries(items.map((item) => [item.label, item.range]));
}

describe("SnippetCompletionProvider — upstream provideCompletionItems", () => {
    it("an item is the snippet: prefix as label, name as description, description as detail, a snippet to insert", async () => {
        const { items } = setup([snippet("for", { name: "For Loop", description: "A loop", body: "for ($1) {}" })]);
        expect(await items("fo|")).toEqual([
            {
                id: "snippet:s/For Loop",
                label: "for",
                labelDescription: "For Loop",
                kind: 14,
                detail: "A loop",
                insertText: "for ($1) {}",
                insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
                sortText: "z-for",
                range: { insert: createRange(3, 0, 3, 2), replace: createRange(3, 0, 3, 2) },
            },
        ]);
    });

    it("user and workspace snippets sort above those of extensions: `a-` before `z-`", async () => {
        const { items } = setup([
            snippet("fo", { snippetSource: SnippetSource.Extension }),
            snippet("for", { snippetSource: SnippetSource.User }),
            snippet("fox", { snippetSource: SnippetSource.Workspace }),
        ]);
        expect((await items("fo|")).map((item) => item.sortText)).toEqual(["z-fo", "a-for", "a-fox"]);
    });

    it("without a description the detail is the name", async () => {
        const { items } = setup([snippet("for", { name: "For Loop" })]);
        expect((await items("fo|"))[0].detail).toBe("For Loop");
    });

    it("a prefix that does not match the word is not offered", async () => {
        const { items } = setup([snippet("for"), snippet("while")]);
        expect((await items("wh|")).map((item) => item.label)).toEqual(["while"]);
    });

    it("the characters of the word appear in the prefix in order, case ignored", async () => {
        const { items } = setup([snippet("forEach"), snippet("format")]);
        expect((await items("FE|")).map((item) => item.label)).toEqual(["forEach"]);
    });

    it("the rest of the prefix right of the caret is replaced, not just inserted before", async () => {
        const { items } = setup([snippet("for")]);
        expect(ranges(await items("fo|r"))).toEqual({
            for: { insert: createRange(3, 0, 3, 2), replace: createRange(3, 0, 3, 3) },
        });
    });

    it("a prefix with a non-word character starts there: `#reg` → `#region`", async () => {
        const { items } = setup([snippet("#region")]);
        expect(ranges(await items("  #reg|"))).toEqual({
            "#region": { insert: createRange(3, 2, 3, 6), replace: createRange(3, 2, 3, 6) },
        });
    });

    it("a prefix spanning several words starts at the first: `markdownlint-dis` → `markdownlint-disable`", async () => {
        const { items } = setup([snippet("markdownlint-disable"), snippet("disable")]);
        expect(ranges(await items("<!-- markdownlint-dis|"))).toEqual({
            "markdownlint-disable": { insert: createRange(3, 5, 3, 21), replace: createRange(3, 5, 3, 21) },
            disable: { insert: createRange(3, 18, 3, 21), replace: createRange(3, 18, 3, 21) },
        });
    });

    it("the character right after a word is an anchor: `x.fo` → `.foo`", async () => {
        const { items } = setup([snippet(".foo")]);
        expect(ranges(await items("x.fo|"))).toEqual({
            ".foo": { insert: createRange(3, 1, 3, 4), replace: createRange(3, 1, 3, 4) },
        });
    });

    it("the language's word pattern decides the word: as one word `x.fo` matches no `.foo`", async () => {
        const { items } = setup([snippet(".foo")], { wordPattern: /[\w.]+/g });
        expect(await items("x.fo|")).toEqual([]);
    });

    it("a word pattern without the g flag, matching the empty string, still splits the line into words", async () => {
        const { items } = setup([snippet(".foo")], { wordPattern: /[a-z]*/ });
        expect(ranges(await items("x.fo|"))).toEqual({
            ".foo": { insert: createRange(3, 1, 3, 4), replace: createRange(3, 1, 3, 4) },
        });
    });

    it("two adjacent words of the pattern are two words: `12ab` has the word `ab`, not `b`", async () => {
        const { items } = setup([snippet("ab"), snippet("b")], { wordPattern: /\d+|[a-z]+/ });
        expect(ranges(await items("12ab|"))).toEqual({
            ab: { insert: createRange(3, 2, 3, 4), replace: createRange(3, 2, 3, 4) },
        });
    });

    it("at the start of a word the word is the prefix: `|foo` offers `foo`, not every snippet", async () => {
        const { items } = setup([snippet("foo"), snippet("xyz")]);
        expect(ranges(await items("|foo"))).toEqual({
            foo: { insert: createRange(3, 0, 3, 0), replace: createRange(3, 0, 3, 3) },
        });
    });

    it("inside a word no column is an anchor: `foo.ba` matches `o.bar` from the `.`, not from the `o`", async () => {
        const { items } = setup([snippet("o.bar")]);
        expect(ranges(await items("foo.ba|"))).toEqual({
            "o.bar": { insert: createRange(3, 3, 3, 6), replace: createRange(3, 3, 3, 6) },
        });
    });

    it("right after a non-word character the empty word is no anchor: `x.|` offers `.foo`, not `bar`", async () => {
        const { items } = setup([snippet(".foo"), snippet("bar")]);
        expect((await items("x.|")).map((item) => item.label)).toEqual([".foo"]);
    });

    it("off any word, the text from a non-word character is the prefix: `(|` → `(foo)` from the `(`", async () => {
        const { items } = setup([snippet("(foo)")]);
        expect(ranges(await items("(|"))).toEqual({
            "(foo)": { insert: createRange(3, 0, 3, 1), replace: createRange(3, 0, 3, 1) },
        });
    });

    it("the rest of the prefix right of the caret is replaced from an anchor past the line start too", async () => {
        const { items } = setup([snippet(".foo")]);
        expect(ranges(await items("x.fo|o"))).toEqual({
            ".foo": { insert: createRange(3, 1, 3, 4), replace: createRange(3, 1, 3, 5) },
        });
    });

    it("a whitespace anchor does not serve a prefix with whitespace only inside it", async () => {
        const { items } = setup([snippet("a  ab")]);
        expect(ranges(await items("x  ab|"))).toEqual({
            "a  ab": { insert: createRange(3, 3, 3, 5), replace: createRange(3, 3, 3, 5) },
        });
    });

    it("whitespace elsewhere on the line does not offer every snippet: only right before the caret", async () => {
        const { items } = setup([snippet("for"), snippet("while")]);
        expect((await items("x fo|")).map((item) => item.label)).toEqual(["for"]);
    });

    it("whitespace before the text matches only a prefix that starts with whitespace", async () => {
        const { items } = setup([snippet("a b"), snippet(" ab")]);
        expect((await items("x  ab|")).map((item) => item.label)).toEqual(["a b", " ab"]);
        expect(ranges(await items("x  ab|"))[" ab"]).toEqual({
            insert: createRange(3, 2, 3, 5),
            replace: createRange(3, 2, 3, 5),
        });
    });

    it("after whitespace every snippet is offered, at the caret", async () => {
        const { items } = setup([snippet("for"), snippet("while")]);
        expect(ranges(await items("x |"))).toEqual({
            for: { insert: createRange(3, 2, 3, 2), replace: createRange(3, 2, 3, 2) },
            while: { insert: createRange(3, 2, 3, 2), replace: createRange(3, 2, 3, 2) },
        });
    });

    it("after whitespace a prefix already right of the caret is replaced", async () => {
        const { items } = setup([snippet("#if")]);
        expect(ranges(await items("a |#if"))).toEqual({
            "#if": { insert: createRange(3, 2, 3, 2), replace: createRange(3, 2, 3, 5) },
        });
    });

    it("on an empty line every snippet is offered; mid-word nothing that does not match", async () => {
        const { items } = setup([snippet("for"), snippet("while")]);
        expect((await items("|")).map((item) => item.label)).toEqual(["for", "while"]);
        expect(await items("xy|")).toEqual([]);
    });

    it("a matched snippet is offered once, not again as one of the rest", async () => {
        const { items } = setup([snippet(" x")]);
        expect((await items("a  |")).map((item) => item.label)).toEqual([" x"]);
    });

    it("an auto-closed character right of the caret is eaten when the prefix is the pair: `(fo|)` → `(foo)`", async () => {
        const pairs = { autoClosingPairs: [{ open: "(", close: ")", notIn: [] }] };
        expect(ranges(await setup([snippet("(foo)")], pairs).items("(fo|)"))).toEqual({
            "(foo)": { insert: createRange(3, 0, 3, 3), replace: createRange(3, 0, 3, 4) },
        });
        // Not a pair of the language, not the pair the prefix is wrapped in, or no language configuration: kept.
        const brackets = { autoClosingPairs: [{ open: "[", close: "]", notIn: [] }] };
        expect(ranges(await setup([snippet("(foo)")], brackets).items("(fo|)"))["(foo)"]).toEqual({
            insert: createRange(3, 0, 3, 3),
            replace: createRange(3, 0, 3, 3),
        });
        expect(ranges(await setup([snippet("(foo")], pairs).items("(fo|)"))["(foo"]).toEqual({
            insert: createRange(3, 0, 3, 3),
            replace: createRange(3, 0, 3, 3),
        });
        expect(ranges(await setup([snippet("foo)")], pairs).items("(fo|)"))["foo)"]).toEqual({
            insert: createRange(3, 1, 3, 3),
            replace: createRange(3, 1, 3, 3),
        });
        // The pair's close is not right of the caret, or the match does not start at its open: kept.
        expect(ranges(await setup([snippet("(foo)")], pairs).items("(fo|"))["(foo)"]).toEqual({
            insert: createRange(3, 0, 3, 3),
            replace: createRange(3, 0, 3, 3),
        });
        expect(ranges(await setup([snippet("(foo)")], pairs).items("y fo|)"))["(foo)"]).toEqual({
            insert: createRange(3, 2, 3, 4),
            replace: createRange(3, 2, 3, 4),
        });
        expect(ranges(await setup([snippet("(foo)")]).items("(fo|)"))["(foo)"]).toEqual({
            insert: createRange(3, 0, 3, 3),
            replace: createRange(3, 0, 3, 3),
        });
    });

    it("asks for the snippets of the request's language and the file's path", async () => {
        const { items, getSnippets } = setup([]);
        await items("|", "javascript");
        expect(getSnippets).toHaveBeenCalledWith("javascript", "/p/a.ts");
    });

    it("an untitled document is matched by the path of its URI", async () => {
        const { items, getSnippets } = setup([], undefined, Uri.parse("untitled:Untitled-1"));
        await items("|");
        expect(getSnippets).toHaveBeenCalledWith("typescript", "Untitled-1");
    });

    it("a file URI is matched by its file system path: a UNC path keeps the host", async () => {
        const { items, getSnippets } = setup([], undefined, Uri.parse("file://host/p/a.ts"));
        await items("|");
        expect(getSnippets).toHaveBeenCalledWith("typescript", "//host/p/a.ts");
    });

    it("a URI of another scheme is matched by its path as is, not as a file system path", async () => {
        const { items, getSnippets } = setup([], undefined, Uri.parse("untitled:/C:/notes.md"));
        await items("|");
        expect(getSnippets).toHaveBeenCalledWith("typescript", "/C:/notes.md");
    });

    it("without an active editor nothing is asked", async () => {
        const getSnippets = vi.fn(() => Promise.resolve([snippet("for")]));
        const editors = { getActiveEditor: () => undefined } as unknown as IEditorService;
        const configurations = { get: () => undefined } as unknown as ILanguageConfigurationService;
        const provider = new SnippetCompletionProvider({ getSnippets }, editors, configurations);
        const request = { uri: "file:///p/a.ts", languageId: "typescript", versionId: 1, line: 0, character: 0 };
        expect(await provider.provideCompletionItems(request)).toEqual({ items: [], isIncomplete: false });
        expect(getSnippets).not.toHaveBeenCalled();
    });

    it("a request for a document other than the active editor's gets nothing", async () => {
        const { provider, getSnippets } = setup([snippet("for")]);
        const result = await provider.provideCompletionItems({
            uri: "file:///p/other.ts",
            languageId: "typescript",
            versionId: 1,
            line: 0,
            character: 0,
        });
        expect(result).toEqual({ items: [], isIncomplete: false });
        expect(getSnippets).not.toHaveBeenCalled();
    });

    it("resolve gives the body as it is inserted, without tab stops, as the documentation", async () => {
        const { provider, items } = setup([snippet("for", { body: "for (${1:i}) {\n\t$0\n}" })]);
        const [item] = await items("fo|");
        expect(await provider.resolveCompletionItem(item.id ?? "")).toEqual({ documentation: "for (i) {\n\t\n}" });
        expect(await provider.resolveCompletionItem("snippet:unknown")).toBeNull();
    });

    it("declares no trigger characters", () => {
        expect(setup([]).provider.triggerCharacters).toEqual([]);
    });
});
