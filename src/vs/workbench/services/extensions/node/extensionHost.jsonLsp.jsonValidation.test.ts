import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { provideCompletions } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import {
    buildJsonLanguageFeatures,
    type IJsonDocument,
    type IOpenJsonOptions,
    markerMessagesOnce,
    openJsonDocument,
    until,
    whenServerReady,
} from "../../../../../TestUtils/JsonLanguageFeaturesHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import type { IWireLanguageStatusItem } from "../../../api/common/wireTypes.ts";

import type { IExtensionRegistration } from "./iExtensionEntry.ts";

// `contributes.jsonValidation` of an installed extension: upstream's client reads it from `extensions.all` and
// re-reads it on `extensions.onDidChange`, so an install, an uninstall and an update reach the open document.

const LOCAL_SCHEMA = JSON.stringify({
    type: "object",
    properties: { toolMode: { enum: ["fast", "safe"], description: "How the tool runs." } },
});
const REMOTE_SCHEMA = JSON.stringify({
    type: "object",
    properties: { remoteFlag: { type: "boolean", description: "A flag from the remote schema." } },
});
const UPDATED_SCHEMA = JSON.stringify({
    type: "object",
    properties: { updatedKey: { type: "string", description: "Added by the new version." } },
});

describe("ExtensionHost — built-in JSON language features: contributes.jsonValidation", () => {
    let json: IJsonDocument | undefined;
    let server: Server;
    let origin = "";
    let requests: string[] = [];
    let extensionDir = "";

    beforeAll(buildJsonLanguageFeatures, 120_000);

    beforeAll(async () => {
        server = createServer((request, response) => {
            requests.push(request.url ?? "");
            response.writeHead(200, { "Content-Type": "application/json" }).end(REMOTE_SCHEMA);
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
        extensionDir = mkdtempSync(path.join(tmpdir(), "diode-json-validation-"));
        writeFileSync(path.join(extensionDir, "schema.json"), LOCAL_SCHEMA);
        writeFileSync(path.join(extensionDir, "updated.json"), UPDATED_SCHEMA);
    });

    afterAll(async () => {
        await new Promise((resolve) => server.close(resolve));
        rmSync(extensionDir, { recursive: true, force: true });
    });

    afterEach(async () => {
        await json?.harness.dispose();
        json = undefined;
        requests = [];
    });

    /** An extension with only a manifest on disk: never activated, it is in the catalog all the same. */
    function toolExtension(version: string, jsonValidation: readonly unknown[], name = "tool"): IExtensionRegistration {
        return {
            id: `test.${name}`,
            manifest: { name, publisher: "test", version, contributes: { jsonValidation } },
            mainPath: path.join(extensionDir, "extension.js"),
            activationEvents: [],
        };
    }

    const LOCAL = { fileMatch: ["**/.tool/settings.json", "*.tool.json", "!skip.tool.json"], url: "./schema.json" };

    async function open(fileName: string, content: string, options: IOpenJsonOptions = {}): Promise<IJsonDocument> {
        json = await openJsonDocument(fileName, content, options);
        return json;
    }

    async function labelsAt(doc: IJsonDocument, line: number, character: number): Promise<string[]> {
        const { items } = await provideCompletions(doc.harness, doc.at(line, character));
        return items.map((item) => item.label);
    }

    async function completesOnce(doc: IJsonDocument, line: number, character: number, label: string): Promise<void> {
        await until(`completion of ${label}`, async () => (await labelsAt(doc, line, character)).includes(label));
    }

    it(
        "installing an extension brings its schema to the open file, uninstalling takes it away",
        { timeout: 90_000 },
        async () => {
            const doc = await open(".tool/settings.json", '{ "toolMode": 1 }\n');
            await whenServerReady(doc);
            expect(await labelsAt(doc, 0, 2)).not.toContain('"toolMode"');
            expect(doc.markers()).toEqual([]);

            const installed = doc.harness.host.registerExtension(toolExtension("1.0.0", [LOCAL]));

            expect(await markerMessagesOnce(doc, "Value is not accepted")).toEqual([
                'Value is not accepted. Valid values: "fast", "safe".',
            ]);

            installed.dispose();

            await until("the schema's marker gone", () => Promise.resolve(doc.markers().length === 0));
        },
    );

    it("a `./` schema of the extension: keys with their description", { timeout: 60_000 }, async () => {
        const doc = await open("project/.tool/settings.json", '{\n  ""\n}\n', {
            beforeActivation: (harness) => harness.host.registerExtension(toolExtension("1.0.0", [LOCAL])),
        });
        await completesOnce(doc, 1, 3, "toolMode");
        const { items } = await provideCompletions(doc.harness, doc.at(1, 3));
        expect(JSON.stringify(items.find((item) => item.label === "toolMode")?.documentation)).toContain(
            "How the tool runs.",
        );
    });

    it("a file name pattern matches in any folder, a `!` pattern excludes", { timeout: 60_000 }, async () => {
        const options: IOpenJsonOptions = {
            files: { "deep/skip.tool.json": '{ "toolMode": 1 }\n' },
            beforeActivation: (harness) => harness.host.registerExtension(toolExtension("1.0.0", [LOCAL])),
        };
        const doc = await open("deep/a.tool.json", '{ "toolMode": 1 }\n', options);
        expect(await markerMessagesOnce(doc, "Value is not accepted")).toHaveLength(1);
        await doc.harness.dispose();

        const skipped = await open("deep/skip.tool.json", '{ "toolMode": 1 }\n', options);
        await whenServerReady(skipped);
        await settle(50);
        expect(skipped.markers()).toEqual([]);
        expect(await labelsAt(skipped, 0, 2)).not.toContain('"toolMode"');
    });

    it("an http(s) schema is downloaded without asking for trust", { timeout: 60_000 }, async () => {
        const items = new Map<number, IWireLanguageStatusItem>();
        const doc = await open("remote.json", '{ "remoteFlag": 1 }\n', {
            beforeActivation: (harness) =>
                harness.host.registerExtension(
                    toolExtension("1.0.0", [{ fileMatch: "remote.json", url: `${origin}/remote-schema.json` }]),
                ),
            languageStatusSink: {
                update: (item) => items.set(item.handle, item),
                remove: (handle) => items.delete(handle),
                clear: () => {
                    items.clear();
                },
            },
        });
        expect(await markerMessagesOnce(doc, "Incorrect type")).toEqual(['Incorrect type. Expected "boolean".']);
        expect(requests).toEqual(["/remote-schema.json"]);
        await until("the schema status", () =>
            Promise.resolve([...items.values()].some((item) => item.text === "Schema validated")),
        );
        expect([...items.values()].find((item) => item.text === "Schema validated")?.detail).toBe(
            "JSON schema configured",
        );
    });

    it("two extensions on one file: both schemas apply", { timeout: 60_000 }, async () => {
        const doc = await open("package.tool.json", '{ "toolMode": 1, "remoteFlag": 1 }\n', {
            beforeActivation: (harness) => {
                harness.host.registerExtension(toolExtension("1.0.0", [LOCAL]));
                harness.host.registerExtension(
                    toolExtension(
                        "1.0.0",
                        [{ fileMatch: "*.tool.json", url: `${origin}/remote-schema.json` }],
                        "other",
                    ),
                );
            },
        });
        await markerMessagesOnce(doc, "Incorrect type");
        expect((await markerMessagesOnce(doc, "Value is not accepted")).toSorted()).toEqual([
            'Incorrect type. Expected "boolean".',
            'Value is not accepted. Valid values: "fast", "safe".',
        ]);
    });

    it("an update with another jsonValidation replaces the schema", { timeout: 60_000 }, async () => {
        let installed: { dispose(): void } | undefined;
        const doc = await open(".tool/settings.json", '{\n  ""\n}\n', {
            beforeActivation: (harness) => {
                installed = harness.host.registerExtension(toolExtension("1.0.0", [LOCAL]));
            },
        });
        await completesOnce(doc, 1, 3, "toolMode");

        installed?.dispose();
        doc.harness.host.registerExtension(
            toolExtension("2.0.0", [{ fileMatch: "**/.tool/settings.json", url: "./updated.json" }]),
        );

        await completesOnce(doc, 1, 3, "updatedKey");
        expect(await labelsAt(doc, 1, 3)).not.toContain("toolMode");
    });
});
