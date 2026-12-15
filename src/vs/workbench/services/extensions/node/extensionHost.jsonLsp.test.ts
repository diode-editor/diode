import { afterEach, beforeAll, describe, expect, it } from "vitest";

import {
    provideCompletions,
    provideDocumentSymbols,
    provideHovers,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import {
    buildJsonLanguageFeatures,
    type IJsonDocument,
    type IOpenJsonOptions,
    openJsonDocument,
    until,
} from "../../../../../TestUtils/JsonLanguageFeaturesHarness.ts";
import type { ICoreCompletionItem } from "../../../../editor/common/languages/iCompletionSource.ts";

// Completion, hover and validation by a JSON schema of the built-in JSON language features against the real server.

const SCHEMA_OBJECT = {
    type: "object",
    properties: {
        semi: { type: "boolean", description: "Print semicolons at the ends of statements." },
        quoteProps: { enum: ["as-needed", "consistent", "preserve"], description: "When to quote object properties." },
    },
};
const SCHEMA = JSON.stringify(SCHEMA_OBJECT);

describe("ExtensionHost — built-in JSON language features: schema completion, hover, validation", () => {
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

    async function completionsAt(
        doc: IJsonDocument,
        line: number,
        character: number,
        expected: string,
    ): Promise<readonly ICoreCompletionItem[]> {
        let items: readonly ICoreCompletionItem[] = [];
        await until(`completion of ${expected}`, async () => {
            items = (await provideCompletions(doc.harness, doc.at(line, character))).items;
            return items.some((item) => item.label === expected);
        });
        return items;
    }

    async function hoverAt(doc: IJsonDocument, line: number, character: number): Promise<string> {
        let text = "";
        await until("a hover", async () => {
            const hovers = await provideHovers(doc.harness, doc.at(line, character));
            text = hovers.flatMap((hover) => hover.contents).join("\n");
            return text !== "";
        });
        return text;
    }

    async function messages(doc: IJsonDocument, expected: string): Promise<string[]> {
        await until(`a marker "${expected}"`, () =>
            Promise.resolve(doc.markers().some((marker) => marker.message.includes(expected))),
        );
        return doc.markers().map((marker) => marker.message);
    }

    it("`$schema` on a file next to the document: keys with their description", { timeout: 60_000 }, async () => {
        const doc = await open("a.json", '{\n  "$schema": "./schema.json",\n  ""\n}\n', {
            files: { "schema.json": SCHEMA },
        });
        const items = await completionsAt(doc, 2, 3, "semi");
        expect(items.map((item) => item.label)).toEqual(expect.arrayContaining(["semi", "quoteProps"]));
        expect(JSON.stringify(items.find((item) => item.label === "semi")?.documentation)).toContain(
            "Print semicolons",
        );
    });

    it("`json.schemas` with an inline schema: values of an enum", { timeout: 60_000 }, async () => {
        const doc = await open("prettier.json", '{ "quoteProps":  }\n', {
            configuration: { json: { schemas: [{ fileMatch: ["prettier.json"], schema: SCHEMA_OBJECT }] } },
        });
        const items = await completionsAt(doc, 0, 16, '"consistent"');
        expect(items.map((item) => item.label)).toEqual(
            expect.arrayContaining(['"as-needed"', '"consistent"', '"preserve"']),
        );
    });

    it("hover on a key shows the schema's description", { timeout: 60_000 }, async () => {
        const doc = await open("a.json", '{ "$schema": "./schema.json", "semi": true }\n', {
            files: { "schema.json": SCHEMA },
        });
        expect(await hoverAt(doc, 0, 33)).toContain("Print semicolons at the ends of statements");
    });

    it("a value of the wrong type is marked by the schema", { timeout: 60_000 }, async () => {
        const doc = await open("a.json", '{ "$schema": "./schema.json", "semi": 1 }\n', {
            files: { "schema.json": SCHEMA },
        });
        expect(await messages(doc, "Incorrect type")).toContain('Incorrect type. Expected "boolean".');
        const marker = doc.markers().find((m) => m.message.startsWith("Incorrect type"));
        // A schema violation is a warning, as in VS Code.
        expect(marker).toMatchObject({
            severity: 1,
            range: { start: { line: 0, character: 38 }, end: { line: 0, character: 39 } },
        });
    });

    it("editing `json.schemas` revalidates the open document without a restart", { timeout: 60_000 }, async () => {
        const doc = await open("prettier.json", '{ "semi": 1 }\n');
        // No schema yet: `semi` is just a key, its value is no error.
        await until(
            "the server up",
            async () => (await provideDocumentSymbols(doc.harness, doc.document())).length > 0,
        );
        expect(doc.markers()).toEqual([]);

        await doc.harness.extensionConfiguration.updateValue("json.schemas", [
            { fileMatch: ["prettier.json"], schema: SCHEMA_OBJECT },
        ]);

        expect(await messages(doc, "Incorrect type")).toEqual(['Incorrect type. Expected "boolean".']);
    });
});
