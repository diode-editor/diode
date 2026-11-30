import { describe, expect, it, vi } from "vitest";

import { makeLogger } from "../../../../../TestUtils/configurationLayersFixture.ts";
import { Disposable } from "../../../../base/common/lifecycle.ts";
import { NULL_LANGUAGE_CONFIGURATION_SERVICE } from "../../../../editor/common/languages/iLanguageConfigurationService.ts";
import { type ILanguageService, NULL_LANGUAGE_SERVICE } from "../../../../editor/common/languages/iLanguageService.ts";
import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";
import type { IEditorService } from "../../../services/editor/common/editorService.ts";
import type { CompletionService } from "../../suggest/browser/completionService.ts";

import { SnippetsService } from "./snippetsService.ts";

const LANGUAGES: ILanguageService = {
    ...NULL_LANGUAGE_SERVICE,
    getRegisteredLanguageIds: () => ["plaintext", "typescript", "javascript", "javascriptreact"],
};

function extension(snippets: unknown, extra: Partial<IExtension["manifest"]> = {}): IExtension {
    return {
        id: "pub.ext",
        location: "ext/",
        isBuiltin: false,
        manifest: {
            name: "ext",
            publisher: "pub",
            version: "1.0.0",
            engines: { vscode: "*" },
            contributes: { snippets },
            ...extra,
        },
    };
}

function snippetsJson(...prefixes: string[]): string {
    return JSON.stringify(
        Object.fromEntries(prefixes.map((prefix) => [`${prefix} name`, { prefix, body: `${prefix} body` }])),
    );
}

function service(): { service: SnippetsService; setSupport: ReturnType<typeof vi.fn> } {
    const setSupport = vi.fn(() => Disposable.None);
    const completion = { setSnippetSuggestSupport: setSupport } as unknown as CompletionService;
    return {
        service: new SnippetsService(LANGUAGES, NULL_LANGUAGE_CONFIGURATION_SERVICE, {} as IEditorService, completion),
        setSupport,
    };
}

describe("SnippetsService — contributes.snippets", () => {
    it("hands its completion provider to the suggest widget", () => {
        const { setSupport } = service();
        expect(setSupport).toHaveBeenCalledTimes(1);
    });

    it("reads nothing at registration; the first request for a language reads only the files that may serve it", async () => {
        const { service: snippets } = service();
        const read = vi.fn((location: string) =>
            Promise.resolve(location.endsWith("ts.json") ? snippetsJson("ts") : snippetsJson("js")),
        );
        snippets.registerExtensionSnippets(
            [
                extension([
                    { language: "typescript", path: "./snippets/ts.json" },
                    { language: "javascript", path: "./snippets/js.json" },
                ]),
            ],
            read,
            makeLogger(),
        );
        expect(read).not.toHaveBeenCalled();

        const found = await snippets.getSnippets("typescript", "/p/a.ts");
        expect(found.map((s) => s.prefix)).toEqual(["ts"]);
        expect(read.mock.calls).toEqual([["ext/snippets/ts.json"]]);

        await snippets.getSnippets("typescript", "/p/b.ts");
        expect(read).toHaveBeenCalledTimes(1);
    });

    it("getSnippetsSync: empty until the files are read, starts reading only the files for the language", async () => {
        const { service: snippets } = service();
        const read = vi.fn((location: string) =>
            Promise.resolve(location.endsWith("ts.json") ? snippetsJson("ts", "") : snippetsJson("js")),
        );
        snippets.registerExtensionSnippets(
            [
                extension([
                    { language: "typescript", path: "./snippets/ts.json" },
                    { language: "javascript", path: "./snippets/js.json" },
                ]),
            ],
            read,
            makeLogger(),
        );
        expect(snippets.getSnippetsSync("typescript", "/p/a.ts")).toEqual([]);
        expect(read.mock.calls).toEqual([["ext/snippets/ts.json"]]);
        await vi.waitFor(() => {
            expect(snippets.getSnippetsSync("typescript", "/p/a.ts").map((s) => s.prefix)).toEqual(["ts"]);
        });
        expect(read).toHaveBeenCalledTimes(1);
    });

    it("a file without a language is read for every language and its `scope` decides", async () => {
        const { service: snippets } = service();
        const content = JSON.stringify({
            Ts: { prefix: "ts", body: "x", scope: "typescript" },
            Js: { prefix: "js", body: "x", scope: "javascript" },
        });
        snippets.registerExtensionSnippets(
            [extension([{ path: "all.code-snippets" }])],
            () => Promise.resolve(content),
            makeLogger(),
        );
        expect((await snippets.getSnippets("javascript", "/a.js")).map((s) => s.prefix)).toEqual(["js"]);
    });

    it("one file named by two entries serves both languages and is read once", async () => {
        const { service: snippets } = service();
        const read = vi.fn(() => Promise.resolve(snippetsJson("for")));
        snippets.registerExtensionSnippets(
            [
                extension([
                    { language: "javascript", path: "./snippets/js.code-snippets" },
                    { language: "javascriptreact", path: "./snippets/js.code-snippets" },
                ]),
            ],
            read,
            makeLogger(),
        );
        expect((await snippets.getSnippets("javascript", "/a.js")).map((s) => s.prefix)).toEqual(["for"]);
        expect((await snippets.getSnippets("javascriptreact", "/a.jsx")).map((s) => s.prefix)).toEqual(["for"]);
        expect(read).toHaveBeenCalledTimes(1);
    });

    it("a file named first with a language stays that language's when another entry names it without one", async () => {
        const { service: snippets } = service();
        snippets.registerExtensionSnippets(
            [
                extension([
                    { language: "typescript", path: "./snippets/all.code-snippets" },
                    { path: "./snippets/all.code-snippets" },
                ]),
            ],
            () => Promise.resolve(snippetsJson("for")),
            makeLogger(),
        );
        expect((await snippets.getSnippets("typescript", "/a.ts")).map((s) => s.prefix)).toEqual(["for"]);
        expect(await snippets.getSnippets("javascript", "/a.js")).toEqual([]);
    });

    it("snippets without a prefix and those the file's include/exclude rules out are not offered", async () => {
        const { service: snippets } = service();
        const content = JSON.stringify({
            Template: { body: "x" },
            Tests: { prefix: "test", body: "x", include: "*.test.ts" },
            Plain: { prefix: "plain", body: "x" },
        });
        snippets.registerExtensionSnippets(
            [extension([{ language: "typescript", path: "s.json" }])],
            () => Promise.resolve(content),
            makeLogger(),
        );
        expect((await snippets.getSnippets("typescript", "/p/a.ts")).map((s) => s.prefix)).toEqual(["plain"]);
        expect((await snippets.getSnippets("typescript", "/p/a.test.ts")).map((s) => s.prefix)).toEqual([
            "plain",
            "test",
        ]);
    });

    it("sorted by source (the extension's display name, else its name), then by name", async () => {
        const { service: snippets } = service();
        const files: Readonly<Record<string, string>> = {
            "b/s.json": JSON.stringify({
                Z: { prefix: "z", body: "x" },
                A: { prefix: "a", body: "x" },
                M: { prefix: "m", body: "x" },
            }),
            "a/s.json": JSON.stringify({ M: { prefix: "m", body: "x" } }),
        };
        snippets.registerExtensionSnippets(
            [
                { ...extension([{ language: "typescript", path: "s.json" }], { displayName: "Beta" }), location: "b/" },
                { ...extension([{ language: "typescript", path: "s.json" }], { name: "alpha" }), location: "a/" },
            ],
            (location) => Promise.resolve(files[location]),
            makeLogger(),
        );
        const found = await snippets.getSnippets("typescript", "/a.ts");
        expect(found.map((s) => [s.source, s.name])).toEqual([
            ["Beta", "A"],
            ["Beta", "M"],
            ["Beta", "Z"],
            ["alpha", "M"],
        ]);
    });

    it("a snippet's identifier is its file's path inside the extension and its name", async () => {
        const { service: snippets } = service();
        snippets.registerExtensionSnippets(
            [extension([{ language: "typescript", path: "./snippets/ts.json" }])],
            () => Promise.resolve(snippetsJson("ts")),
            makeLogger(),
        );
        const [found] = await snippets.getSnippets("typescript", "/a.ts");
        expect(found.snippetIdentifier).toBe("snippets/ts.json/ts name");
    });

    it("a file named first without a language keeps each snippet's `scope` when another entry names a language", async () => {
        const { service: snippets } = service();
        const content = JSON.stringify({ Js: { prefix: "js", body: "x", scope: "javascript" } });
        snippets.registerExtensionSnippets(
            [extension([{ path: "all.code-snippets" }, { language: "typescript", path: "all.code-snippets" }])],
            () => Promise.resolve(content),
            makeLogger(),
        );
        expect((await snippets.getSnippets("javascript", "/a.js")).map((s) => s.prefix)).toEqual(["js"]);
        expect(await snippets.getSnippets("typescript", "/a.ts")).toEqual([]);
    });

    it("a language of the form `a.b` also gets the snippets contributed for `a`", async () => {
        const { service: snippets } = service();
        snippets.registerExtensionSnippets(
            [extension([{ language: "typescript", path: "s.json" }])],
            () => Promise.resolve(snippetsJson("ts")),
            makeLogger(),
        );
        expect((await snippets.getSnippets("typescript.special", "/a.ts")).map((s) => s.prefix)).toEqual(["ts"]);
    });

    it.each([
        [{ language: "typescript" }, "expected string in `contributes.snippets.path`"],
        [{ language: "typescript", path: "  " }, "expected string in `contributes.snippets.path`"],
        [null, "expected string in `contributes.snippets.path`"],
        [{ path: "./snippets/ts.json" }, "must be a `.code-snippets`-file"],
        [{ language: " ", path: "./snippets/ts.json" }, "must be a `.code-snippets`-file"],
        [{ language: "cobol", path: "./snippets/cobol.json" }, "unknown language in `contributes.snippets.language`"],
        [{ language: "typescript", path: "../other/ts.json" }, "to be inside the extension's folder"],
        [{ language: "typescript", path: "/etc/ts.json" }, "to be inside the extension's folder"],
    ])("an invalid entry %j is a warning and is skipped", async (entry, message) => {
        const { service: snippets } = service();
        const log = makeLogger();
        const read = vi.fn(() => Promise.resolve(snippetsJson("x")));
        snippets.registerExtensionSnippets([extension([entry])], read, log);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining(message));
        expect(log.warn.mock.calls[0][0]).toMatch(/^pub\.ext: /);
        expect(await snippets.getSnippets("typescript", "/a.ts")).toEqual([]);
        expect(read).not.toHaveBeenCalled();
    });

    it("`contributes.snippets` that is not an array is a warning", () => {
        const { service: snippets } = service();
        const log = makeLogger();
        snippets.registerExtensionSnippets([extension({ path: "x.json" })], vi.fn(), log);
        expect(log.warn).toHaveBeenCalledWith("pub.ext: `contributes.snippets` must be an array");
    });

    it("an extension without snippets is skipped quietly", async () => {
        const { service: snippets } = service();
        const log = makeLogger();
        const { contributes: _, ...withoutContributes } = extension(undefined).manifest;
        snippets.registerExtensionSnippets(
            [extension(undefined), { ...extension(undefined), manifest: withoutContributes }],
            vi.fn(),
            log,
        );
        expect(log.warn).not.toHaveBeenCalled();
        expect(await snippets.getSnippets("typescript", "/a.ts")).toEqual([]);
    });
});
