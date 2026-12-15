import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { provideCodeActions } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import {
    buildJsonLanguageFeatures,
    type IJsonDocument,
    type IOpenJsonOptions,
    openJsonDocument,
    until,
} from "../../../../../TestUtils/JsonLanguageFeaturesHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import type { IWireLanguageStatusItem } from "../../../api/common/wireTypes.ts";

import type { ExtensionMementoValue, IExtensionStateStore } from "./extensionStateStore.ts";

// Syntax and schema validation of the built-in JSON language features, schemas from http(s) and their trust.

const SCHEMA = JSON.stringify({ type: "object", properties: { semi: { type: "boolean" } } });
const ETAG = '"v1"';
/** Trust is checked before any request: the host never resolves. */
const UNTRUSTED_SCHEMA = "http://schemas.example.invalid/schema.json";

/** The state file of a real session, in memory. */
function memoryExtensionState(): IExtensionStateStore {
    const state = new Map<string, ExtensionMementoValue>();
    return {
        get: (extensionId, shared) => state.get(`${extensionId}/${String(shared)}`) ?? {},
        set: (extensionId, shared, value) => state.set(`${extensionId}/${String(shared)}`, value),
    };
}

describe("ExtensionHost — built-in JSON language features: validation", () => {
    let json: IJsonDocument | undefined;
    let server: Server;
    let origin = "";
    let requests: string[] = [];

    beforeAll(buildJsonLanguageFeatures, 120_000);

    beforeAll(async () => {
        server = createServer((request, response) => {
            const ifNoneMatch = request.headers["if-none-match"];
            requests.push(`${request.url ?? ""}${ifNoneMatch === undefined ? "" : ` if-none-match ${ifNoneMatch}`}`);
            if (request.url === "/missing.json") {
                response.writeHead(404).end("no such schema");
            } else if (ifNoneMatch === ETAG) {
                response.writeHead(304).end();
            } else {
                response.writeHead(200, { "Content-Type": "application/json", ETag: ETAG }).end(SCHEMA);
            }
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    });

    afterAll(async () => {
        await new Promise((resolve) => server.close(resolve));
    });

    afterEach(async () => {
        await json?.harness.dispose();
        json = undefined;
        requests = [];
    });

    async function open(fileName: string, content: string, options: IOpenJsonOptions = {}): Promise<IJsonDocument> {
        json = await openJsonDocument(fileName, content, options);
        return json;
    }

    async function messagesOnceSettled(doc: IJsonDocument, expected: string): Promise<string[]> {
        await until(`a marker "${expected}"`, () =>
            Promise.resolve(doc.markers().some((marker) => marker.message.includes(expected))),
        );
        return doc.markers().map((marker) => marker.message);
    }

    /** The server validates on open; a marker that would come comes within this. */
    async function noMarkersAfterValidation(doc: IJsonDocument, probe: string): Promise<void> {
        await until(`the server answers for ${probe}`, async () => {
            await settle(500);
            return true;
        });
        expect(doc.markers()).toEqual([]);
    }

    it("`json`: comments and a trailing comma are errors", { timeout: 60_000 }, async () => {
        const doc = await open("a.json", '{\n  // note\n  "a": 1,\n}\n');
        const messages = await messagesOnceSettled(doc, "Trailing comma");
        expect(messages).toEqual(expect.arrayContaining(["Comments are not permitted in JSON.", "Trailing comma"]));
        expect(doc.markers().every((marker) => marker.severity === 0)).toBe(true);
    });

    it("`jsonc`: comments are allowed, a trailing comma is a warning", { timeout: 60_000 }, async () => {
        const doc = await open("a.jsonc", '{\n  // note\n  "a": 1,\n}\n');
        expect(await messagesOnceSettled(doc, "Trailing comma")).toEqual(["Trailing comma"]);
        expect(doc.markers()[0].severity).toBe(1);
    });

    it("`json.validate.enable: false` takes every marker away", { timeout: 60_000 }, async () => {
        const doc = await open("a.json", '{ "a": 1, }\n', { configuration: { json: { validate: { enable: false } } } });
        await noMarkersAfterValidation(doc, "a.json");
    });

    it("a `*.schema.json` is validated by the meta-schema, without the network", { timeout: 60_000 }, async () => {
        const doc = await open(
            "my.schema.json",
            '{ "$schema": "http://json-schema.org/draft-07/schema#", "type": 1 }\n',
        );
        expect(await messagesOnceSettled(doc, "Value is not accepted")).toEqual(
            expect.arrayContaining([expect.stringContaining('Valid values: "array", "boolean"')]),
        );
        expect(requests).toEqual([]);
    });

    it(
        "an http schema is downloaded with its etag; after a restart a 304 serves it from the cache",
        { timeout: 90_000 },
        async () => {
            // `localhost` is always trusted (upstream's `matchesUrlPattern`). The cache lives in the global storage and
            // the etags in the global state: both outlive the session.
            const storage = mkdtempSync(path.join(tmpdir(), "diode-json-cache-"));
            const restartable = {
                storageHomes: () => ({
                    globalStorageHome: storage,
                    workspaceStorageHome: null,
                    logsHome: path.join(storage, "logs"),
                }),
                extensionState: memoryExtensionState(),
            };
            const content = `{ "$schema": "${origin}/schema.json", "semi": 1 }\n`;
            try {
                const first = await open("a.json", content, restartable);
                expect(await messagesOnceSettled(first, "Incorrect type")).toContain(
                    'Incorrect type. Expected "boolean".',
                );
                expect(requests[0]).toBe("/schema.json");
                await first.harness.dispose();
                json = undefined;
                requests = [];

                const second = await open("a.json", content, restartable);
                expect(await messagesOnceSettled(second, "Incorrect type")).toContain(
                    'Incorrect type. Expected "boolean".',
                );
                expect(requests.length).toBeGreaterThan(0);
                expect(requests.every((request) => request === `/schema.json if-none-match ${ETAG}`)).toBe(true);
            } finally {
                rmSync(storage, { recursive: true, force: true });
            }
        },
    );

    it("a network error is a marker on the schema", { timeout: 60_000 }, async () => {
        const doc = await open("a.json", `{ "$schema": "${origin}/missing.json" }\n`);
        const messages = await messagesOnceSettled(doc, "Unable to load schema");
        expect(messages.join("\n")).toContain(`Unable to load schema from '${origin}/missing.json'`);
    });

    it("an untrusted domain is marked and offers to configure trusted domains", { timeout: 60_000 }, async () => {
        const doc = await open("a.json", `{ "$schema": "${UNTRUSTED_SCHEMA}" }\n`);
        const messages = await messagesOnceSettled(doc, "is untrusted");
        expect(messages.join("\n")).toContain(`Location ${UNTRUSTED_SCHEMA} is untrusted`);
        await until("the quick fix", async () => {
            const actions = await provideCodeActions(doc.harness, {
                ...doc.document(),
                range: createRange(0, 20, 0, 20),
            });
            return actions.some((action) => action.title === "Configure Trusted Domains...");
        });
    });

    it(
        "`json.schemaDownload.enable: false`: no download, no marker, the language status offers to enable it",
        { timeout: 60_000 },
        async () => {
            // Upstream filters the schema error out of the markers, so its "Enable Schema Downloading..." quick fix
            // has no diagnostic to attach to: the language status item is what offers the setting.
            const items = new Map<number, IWireLanguageStatusItem>();
            const doc = await open("a.json", `{ "$schema": "${origin}/schema.json", "semi": 1 }\n`, {
                configuration: { json: { schemaDownload: { enable: false } } },
                languageStatusSink: {
                    update: (item) => items.set(item.handle, item),
                    remove: (handle) => items.delete(handle),
                    clear: () => {
                        items.clear();
                    },
                },
            });
            await until("the schema download issue", () =>
                Promise.resolve([...items.values()].some((item) => item.text === "Schema download issue")),
            );
            expect([...items.values()].find((item) => item.text === "Schema download issue")).toMatchObject({
                detail: "Download disabled",
                command: { command: "workbench.action.openSettings", arguments: ["json.schemaDownload.enable"] },
            });
            expect(doc.markers()).toEqual([]);
            expect(requests).toEqual([]);
        },
    );
});
