import { afterEach, beforeAll, describe, expect, it } from "vitest";

import {
    formatDocumentFor,
    provideCompletions,
    provideDocumentSymbols,
    provideFoldingRegions,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import {
    buildJsonLanguageFeatures,
    builtinRegistration,
    declarativeBuiltin,
    type IJsonDocument,
    type IOpenJsonOptions,
    markerMessagesOnce,
    openJsonDocument,
    until,
    whenServerReady,
} from "../../../../../TestUtils/JsonLanguageFeaturesHarness.ts";
import { CancellationTokenNone } from "../../../../base/common/cancellation.ts";
import type { IColorInformation } from "../../../../editor/common/languages/iColorSource.ts";
import type { ICoreDocumentSymbol } from "../../../../editor/common/languages/iDocumentSymbolSource.ts";

// Formatting, outline, folding, colors, sorting and the editor's own config files with the built-in JSON language
// features.

describe("ExtensionHost — built-in JSON language features: document features", () => {
    let json: IJsonDocument | undefined;

    beforeAll(buildJsonLanguageFeatures, 120_000);

    afterEach(async () => {
        await json?.harness.dispose();
        json = undefined;
    });

    async function open(fileName: string, content: string, options: IOpenJsonOptions = {}): Promise<IJsonDocument> {
        json = await openJsonDocument(fileName, content, options);
        return json;
    }

    async function formatted(doc: IJsonDocument): Promise<string> {
        const text = doc.editor.model.document.getText();
        let result = text;
        await until("formatting edits", async () => {
            const edits = await formatDocumentFor(doc.harness, { ...doc.document(), tabSize: 2, insertSpaces: true });
            if (edits === null || edits.length === 0) return false;
            result = applyEdits(text, edits);
            return true;
        });
        return result;
    }

    it("Format Document formats by the editor's indentation", { timeout: 60_000 }, async () => {
        const doc = await open("a.json", '{"a":1,"b":[1,2]}');
        expect(await formatted(doc)).toBe('{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}');
    });

    it("`json.format.keepLines` keeps the existing line breaks", { timeout: 60_000 }, async () => {
        const doc = await open("a.json", '{"a":1,\n"b":[1,2]}', {
            configuration: { json: { format: { keepLines: true } } },
        });
        expect(await formatted(doc)).toBe('{ "a": 1,\n  "b": [ 1, 2 ] }');
    });

    it("`json.format.enable: false` registers no formatter", { timeout: 60_000 }, async () => {
        const doc = await open("a.json", '{"a":1}', { configuration: { json: { format: { enable: false } } } });
        // The client is up once it answers the outline.
        await whenServerReady(doc);
        expect(await formatDocumentFor(doc.harness, { ...doc.document(), tabSize: 2, insertSpaces: true })).toBeNull();
    });

    it("the outline is the tree of keys, folding follows objects and arrays", { timeout: 60_000 }, async () => {
        const doc = await open("a.json", '{\n  "a": {\n    "b": [\n      1\n    ]\n  },\n  "c": 2\n}\n');
        let symbols: readonly ICoreDocumentSymbol[] = [];
        await until("document symbols", async () => {
            symbols = await provideDocumentSymbols(doc.harness, doc.document());
            return symbols.length > 0;
        });
        const names = (list: readonly ICoreDocumentSymbol[]): unknown =>
            list.map((symbol) => [symbol.name, names(symbol.children)]);
        expect(names(symbols)).toEqual([
            ["a", [["b", [["0", []]]]]],
            ["c", []],
        ]);

        const regions = (await provideFoldingRegions(doc.harness, doc.document())).map(({ startLine, endLine }) => [
            startLine,
            endLine,
        ]);
        expect(regions).toEqual(
            expect.arrayContaining([
                [0, 6],
                [1, 4],
                [2, 3],
            ]),
        );
    });

    it("a color string gets its color", { timeout: 60_000 }, async () => {
        // The service marks colors only where the schema says `format: color`.
        const doc = await open("a.json", '{ "fg": "#ff0000" }\n', {
            configuration: {
                json: {
                    schemas: [
                        { fileMatch: ["a.json"], schema: { properties: { fg: { type: "string", format: "color" } } } },
                    ],
                },
            },
        });
        let colors: readonly IColorInformation[] = [];
        await until("document colors", async () => {
            const providers = doc.harness.languageFeatures.colorProvider.ordered({
                uri: doc.editor.uri,
                languageId: doc.document().languageId,
            });
            const all = await Promise.all(
                providers.map((provider) =>
                    provider.provideDocumentColors(
                        { ...doc.document(), document: doc.editor.model.document },
                        CancellationTokenNone,
                    ),
                ),
            );
            colors = all.flatMap((list) => list ?? []);
            return colors.length > 0;
        });
        expect(colors).toEqual([
            {
                range: { start: { line: 0, character: 8 }, end: { line: 0, character: 17 } },
                color: { red: 1, green: 0, blue: 0, alpha: 1 },
            },
        ]);
    });

    it("JSON: Sort Document sorts the keys of the active editor", { timeout: 60_000 }, async () => {
        const doc = await open("a.json", '{\n  "b": 1,\n  "a": { "d": 1, "c": 2 }\n}\n');
        await whenServerReady(doc);
        await doc.harness.commandRegistry.execute("json.sort");
        await until("the sorted document", () =>
            Promise.resolve(doc.editor.model.document.getText().startsWith('{\n  "a"')),
        );
        expect(doc.editor.model.document.getText()).toBe('{\n  "a": {\n    "c": 2,\n    "d": 1\n  },\n  "b": 1\n}');
    });

    it(
        "a `./` schema of a builtin is not on disk: `package.json` gets no load warning",
        { timeout: 60_000 },
        async () => {
            // html-language-features declares `{ fileMatch: "package.json", url: "./schemas/package.schema.json" }`,
            // inside its virtual root `/extensions/html-language-features/out`.
            const log: string[] = [];
            const doc = await open("package.json", '{ "name": "x", }\n', {
                outputSink: {
                    append: (_channel, _label, _level, value) => log.push(value),
                    show: () => undefined,
                    clear: () => undefined,
                    hide: () => undefined,
                },
                beforeActivation: (harness) => {
                    harness.host.registerDeclarativeExtension({
                        ...declarativeBuiltin("html-language-features"),
                        // A builtin's root in the app: virtual, its code comes from the bundle.
                        extensionPath: "/extensions/html-language-features/out",
                    });
                },
            });
            await until("the association dropped", () =>
                Promise.resolve(
                    log.some((line) => line.includes("html-language-features/out/schemas/package.schema.json")),
                ),
            );
            // Associations go to the server before the trailing comma is reported: the document was validated
            // with them.
            expect(await markerMessagesOnce(doc, "Trailing comma")).toEqual(["Trailing comma"]);
        },
    );

    it("settings.json: comments are fine, diode-settings still completes the keys", { timeout: 60_000 }, async () => {
        const doc = await open(".diode/settings.json", '{\n  // my settings\n  "editor.tabSize": 2,\n  \n}\n', {
            extensions: [builtinRegistration("diode-settings", ["onLanguage:json", "onLanguage:jsonc"])],
        });
        await doc.harness.host.activateByEvent("onLanguage:jsonc");
        expect(await markerMessagesOnce(doc, "Trailing comma")).toEqual(["Trailing comma"]);
        await until("a setting key", async () => {
            const { items } = await provideCompletions(doc.harness, doc.at(3, 2));
            // The JSON server, schemaless here, adds its `$schema` beside them.
            return ["workbench.colorTheme", "$schema"].every((key) => items.some((item) => item.label === key));
        });
    });

    it(
        "a snippets file: its comments are no errors, as the template of Configure Snippets is all comments",
        { timeout: 60_000 },
        async () => {
            // Upstream validates snippets files with the core snippets schema (`allowComments`); without it the
            // server reports every comment of the template as `Comments are not permitted in JSON.`
            const doc = await open(
                "my.code-snippets",
                '{\n  // Place your snippets here.\n  "log": { "prefix": "log", "body": "x" },\n  "log": {}\n}\n',
            );
            // The duplicate key is reported once the server validated the document.
            const messages = await markerMessagesOnce(doc, "Duplicate object key");
            expect(messages.filter((message) => message.includes("Comments are not permitted"))).toEqual([]);
        },
    );
});

function applyEdits(
    text: string,
    edits: readonly {
        range: { start: { line: number; character: number }; end: { line: number; character: number } };
        text: string;
    }[],
): string {
    const lines = text.split("\n");
    const offsetOf = (position: { line: number; character: number }): number =>
        lines.slice(0, position.line).reduce((sum, line) => sum + line.length + 1, 0) + position.character;
    return [...edits]
        .sort((a, b) => offsetOf(b.range.start) - offsetOf(a.range.start))
        .reduce(
            (result, edit) =>
                result.slice(0, offsetOf(edit.range.start)) + edit.text + result.slice(offsetOf(edit.range.end)),
            text,
        );
}
