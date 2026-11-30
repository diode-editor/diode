import { describe, expect, it, vi } from "vitest";

import { makeLogger } from "../../../../../TestUtils/configurationLayersFixture.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";

import { selectorChain, type Snippet, SnippetFile, SnippetSource } from "./snippetsFile.ts";

async function load(
    content: unknown,
    defaultScopes?: string[],
    log: ILogger = makeLogger(),
): Promise<{ file: SnippetFile; snippets: Snippet[] }> {
    const text = typeof content === "string" ? content : JSON.stringify(content);
    const file = new SnippetFile(
        SnippetSource.Extension,
        "ext/snippets/s.code-snippets",
        "snippets/s.code-snippets",
        defaultScopes,
        "My Ext",
        () => Promise.resolve(text),
        log,
    );
    await file.load();
    return { file, snippets: file.data };
}

describe("SnippetFile — the format of upstream snippetsFile.ts", () => {
    it("a string body, a description and the extension as the source", async () => {
        const { snippets } = await load({ "For Loop": { prefix: "for", body: "for ($1) {}", description: "Loop" } });
        expect(snippets).toHaveLength(1);
        expect(snippets[0]).toMatchObject({
            name: "For Loop",
            prefix: "for",
            prefixLow: "for",
            body: "for ($1) {}",
            description: "Loop",
            source: "My Ext",
            snippetIdentifier: "snippets/s.code-snippets/For Loop",
            isFileTemplate: false,
        });
    });

    it("an array body and an array description are joined with newlines", async () => {
        const { snippets } = await load({ S: { prefix: "s", body: ["a", "b"], description: ["one", "two"] } });
        expect(snippets[0].body).toBe("a\nb");
        expect(snippets[0].description).toBe("one\ntwo");
    });

    it("a description neither text nor a list, or none, is empty", async () => {
        const { snippets } = await load({
            A: { prefix: "a", body: "x", description: 5 },
            B: { prefix: "b", body: "x" },
        });
        expect(snippets.map((s) => s.description)).toEqual(["", ""]);
    });

    it("trailing commas are fine, as upstream: no warning", async () => {
        const log = makeLogger();
        const { snippets } = await load('{ "S": { "prefix": "s", "body": "x", }, }', undefined, log);
        expect(snippets.map((s) => s.prefix)).toEqual(["s"]);
        expect(log.warn).not.toHaveBeenCalled();
    });

    it("a group's entry that is not an object is skipped, the rest of the group kept", async () => {
        const { snippets } = await load({ Group: { Broken: null, S: { prefix: "s", body: "x" } } });
        expect(snippets.map((s) => s.name)).toEqual(["S"]);
    });

    it("an array prefix gives one snippet per prefix; the lower-cased one is kept for matching", async () => {
        const { snippets } = await load({ S: { prefix: ["Abc", "xyz"], body: "x" } });
        expect(snippets.map((s) => [s.prefix, s.prefixLow])).toEqual([
            ["Abc", "abc"],
            ["xyz", "xyz"],
        ]);
    });

    it("without a prefix the snippet stays, with an empty one (Insert Snippet finds it by name)", async () => {
        const { snippets } = await load({ Doc: { body: "<html>", isFileTemplate: true } });
        expect(snippets.map((s) => [s.name, s.prefix, s.isFileTemplate])).toEqual([["Doc", "", true]]);
    });

    it("a non-string prefix in the array counts as none", async () => {
        const { snippets } = await load({ S: { prefix: [1, "ok"], body: "x" } });
        expect(snippets.map((s) => s.prefix)).toEqual(["", "ok"]);
    });

    it("an entry without a body is a group: its own entries are the snippets", async () => {
        const { snippets } = await load({ group: { A: { prefix: "a", body: "1" }, B: { prefix: "b", body: "2" } } });
        expect(snippets.map((s) => s.name)).toEqual(["A", "B"]);
    });

    it("a body that is neither text nor lines, a null entry and a primitive in a group are skipped", async () => {
        const { snippets } = await load({
            Bad: { prefix: "bad", body: 42 },
            Nothing: null,
            group: { Text: "not a snippet", Good: { prefix: "good", body: "g" } },
        });
        expect(snippets.map((s) => s.name)).toEqual(["Good"]);
    });

    it("`scope` is split by commas and trimmed; empty parts drop", async () => {
        const { snippets } = await load({ S: { prefix: "s", body: "x", scope: "typescript, javascript,," } });
        expect(snippets[0].scopes).toEqual(["typescript", "javascript"]);
    });

    it("the contribution's language wins over the snippet's `scope`", async () => {
        const { snippets } = await load({ S: { prefix: "s", body: "x", scope: "python" } }, ["typescript"]);
        expect(snippets[0].scopes).toEqual(["typescript"]);
    });

    it("comments and trailing commas are fine (JSONC)", async () => {
        const { snippets } = await load('{ // a comment\n "S": { "prefix": "s", "body": "x", }, }');
        expect(snippets.map((s) => s.prefix)).toEqual(["s"]);
    });

    it("broken JSON is a log line, not a failure: what parses is kept", async () => {
        const log = makeLogger();
        const { snippets } = await load('{ "S": { "prefix": "s", "body": "x" }, "T": { "prefix": ', undefined, log);
        expect(snippets.map((s) => s.prefix)).toEqual(["s"]);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("ext/snippets/s.code-snippets"));
    });

    it("a file that is not an object gives no snippets", async () => {
        const { snippets } = await load([{ prefix: "s", body: "x" }]);
        expect(snippets).toEqual([]);
    });

    it("an unreadable file is a logged error and no snippets; it is read once", async () => {
        const log = makeLogger();
        const read = vi.fn(() => Promise.reject(new Error("ENOENT")));
        const file = new SnippetFile(SnippetSource.Extension, "ext/x.json", "x.json", undefined, "Ext", read, log);
        await file.load();
        await file.load();
        expect(file.data).toEqual([]);
        expect(read).toHaveBeenCalledTimes(1);
        expect(log.error).toHaveBeenCalledWith(expect.stringContaining("ext/x.json"), expect.any(Error));
    });
});

describe("SnippetFile.select — upstream _scopeSelect", () => {
    it("the selector chain of `a.b.c` is `a.b.c`, `a.b`, `a`", () => {
        expect(selectorChain("a.b.c")).toEqual(["a.b.c", "a.b", "a"]);
    });

    it("a snippet without scopes is for every language; with scopes only for theirs", async () => {
        const { file } = await load({
            Any: { prefix: "any", body: "x" },
            Ts: { prefix: "ts", body: "x", scope: "typescript" },
        });
        const bucket: Snippet[] = [];
        file.select("python", bucket);
        expect(bucket.map((s) => s.name)).toEqual(["Any"]);
    });

    it("`a.b` also takes the snippets of `a`", async () => {
        const { file } = await load({ Outer: { prefix: "o", body: "x", scope: "source" } });
        const bucket: Snippet[] = [];
        file.select("source.ts", bucket);
        expect(bucket.map((s) => s.name)).toEqual(["Outer"]);
    });
});

describe("Snippet.isFileIncluded — upstream include/exclude", () => {
    async function snippet(include?: unknown, exclude?: unknown): Promise<Snippet> {
        const { snippets } = await load({ S: { prefix: "s", body: "x", include, exclude } });
        return snippets[0];
    }

    it("without patterns every file is in", async () => {
        expect((await snippet()).isFileIncluded("/p/a.ts")).toBe(true);
    });

    it("a pattern without `/` matches the file name, ignoring case", async () => {
        const s = await snippet("*.Test.ts");
        expect(s.isFileIncluded("/p/src/a.test.ts")).toBe(true);
        expect(s.isFileIncluded("/p/src/a.ts")).toBe(false);
    });

    it("a pattern with `/` matches the whole path", async () => {
        const s = await snippet(["**/spec/*.ts"]);
        expect(s.isFileIncluded("/p/spec/a.ts")).toBe(true);
        expect(s.isFileIncluded("/p/src/a.ts")).toBe(false);
    });

    it("exclusion wins over inclusion", async () => {
        const s = await snippet("*.ts", "secret.ts");
        expect(s.isFileIncluded("/p/secret.ts")).toBe(false);
        expect(s.isFileIncluded("/p/open.ts")).toBe(true);
    });

    it("an empty string is no pattern; an empty `include` array lets no file in", async () => {
        expect((await snippet("", "")).isFileIncluded("/p/a.ts")).toBe(true);
        expect((await snippet([])).isFileIncluded("/p/a.ts")).toBe(false);
    });

    it("one matching pattern of several excludes the file", async () => {
        expect((await snippet(undefined, ["other.ts", "a.ts"])).isFileIncluded("/p/a.ts")).toBe(false);
    });

    it("empty patterns inside a list are ignored", async () => {
        expect((await snippet(["", "a.ts"])).isFileIncluded("/p/a.ts")).toBe(true);
        expect((await snippet(undefined, [""])).isFileIncluded("/p/a.ts")).toBe(true);
    });
});
