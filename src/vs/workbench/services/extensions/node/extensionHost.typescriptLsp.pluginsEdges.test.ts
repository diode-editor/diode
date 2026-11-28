import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it, onTestFinished } from "vitest";

import { until } from "../../../../../TestUtils/basedpyrightFixture.ts";
import {
    createExtensionTestHarness,
    documentVersion,
    type IExtensionHarness,
    provideCompletions,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { waitUntil } from "../../../../../TestUtils/timing.ts";
import { buildTypescriptLspExtension } from "../../../../../TestUtils/typescriptLspFixture.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { ILanguageService } from "../../../../editor/common/languages/iLanguageService.ts";
import { NULL_LANGUAGE_SERVICE } from "../../../../editor/common/languages/iLanguageService.ts";

import type { IExtensionRegistration } from "./iExtensionEntry.ts";

const require_ = createRequire(import.meta.url);
const REPO_ROOT = fileURLToPath(new URL("../../../../../..", import.meta.url));
const EXTENSION_DIR = path.join(REPO_ROOT, "extensions/diode-lsp-typescript");
const PLUGIN_EXTENSION_DIR = path.join(REPO_ROOT, "e2e/fixtures/tsServerPlugin");
const SERVER_CLI = require_.resolve("typescript-language-server/lib/cli.mjs");
const TSSERVER_JS = require_.resolve("typescript/lib/tsserver.js");

const PLUGIN_NAME = "diode-fixture-ts-plugin";
const PLUGIN_ENTRY = "diodeFixturePluginEntry";
const WAIT_MS = 60_000;

const TS_LANGUAGE_SERVICE: ILanguageService = {
    ...NULL_LANGUAGE_SERVICE,
    getLanguageIdForResource: (filePath) => (filePath.endsWith(".ts") ? "typescript" : undefined),
    getLanguageDisplayName: () => undefined,
};

const BUNDLED_TYPESCRIPT = { bundledServerPath: SERVER_CLI, bundledTsserverPath: TSSERVER_JS };

type Manifest = IExtensionRegistration["manifest"] & { readonly activationEvents: readonly string[] };

function typescriptRegistration(): IExtensionRegistration {
    const manifest = JSON.parse(readFileSync(path.join(EXTENSION_DIR, "package.json"), "utf8")) as Manifest;
    return {
        id: "diode.diode-lsp-typescript",
        manifest,
        mainPath: path.join(EXTENSION_DIR, "out/extension.cjs"),
        activationEvents: manifest.activationEvents,
    };
}

/** Pids of the processes started (transitively) by this test process whose command line contains `needle`. */
function descendantPids(needle: string): number[] {
    const rows = execFileSync("ps", ["-eo", "pid=,ppid=,args="], { encoding: "utf8" })
        .split("\n")
        .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
        .filter((match): match is RegExpExecArray => match !== null)
        .map((match) => ({ pid: Number(match[1]), ppid: Number(match[2]), args: match[3] }));
    const ours = new Set([process.pid]);
    let grew = true;
    while (grew) {
        grew = false;
        for (const row of rows) {
            if (!ours.has(row.pid) && ours.has(row.ppid)) {
                ours.add(row.pid);
                grew = true;
            }
        }
    }
    return rows
        .filter((row) => row.pid !== process.pid && ours.has(row.pid) && row.args.includes(needle))
        .map((row) => row.pid);
}

interface IFixture {
    readonly harness: IExtensionHarness;
    readonly output: string[];
    untilEntry(present: boolean): Promise<void>;
    untilStarts(count: number): Promise<void>;
    starts(): number;
    configure(configuration: unknown): unknown;
}

async function openTypescript(
    typescript: Readonly<Record<string, unknown>>,
    contributes: Readonly<Record<string, unknown>> | undefined,
): Promise<IFixture> {
    const output: string[] = [];
    const harness = await createExtensionTestHarness({
        languageService: TS_LANGUAGE_SERVICE,
        activateEvents: [],
        configuration: { diode: { lsp: { typescript } } },
        outputSink: { append: (_channel, _label, _level, value) => output.push(value), show: () => undefined },
        extensions: [typescriptRegistration()],
    });
    onTestFinished(() => harness.dispose());
    if (contributes !== undefined) {
        harness.host.registerDeclarativeExtension({
            id: "fixture.plugin",
            manifest: { name: "plugin", publisher: "fixture", version: "0.0.1", contributes },
            extensionPath: PLUGIN_EXTENSION_DIR,
        });
    }
    harness.writeFile("tsconfig.json", JSON.stringify({ compilerOptions: { strict: true } }));
    const mainPath = harness.writeFile("main.ts", "const value = 1;\n");
    const mainUri = Uri.file(mainPath).toString();
    harness.group.openFile(mainPath);
    const starts = (): number => output.filter((line) => line.includes("language server started")).length;
    return {
        harness,
        output,
        starts,
        untilEntry: async (present) => {
            await until(
                present ? "the plugin's entry" : "the entry gone",
                async () => {
                    const result = await provideCompletions(harness, {
                        uri: mainUri,
                        languageId: "typescript",
                        versionId: documentVersion(harness, mainUri),
                        line: 1,
                        character: 0,
                    });
                    const labels = result.items.map((item) => item.label);
                    return labels.includes("value") && labels.includes(PLUGIN_ENTRY) === present ? true : null;
                },
                WAIT_MS,
            );
        },
        untilStarts: (count) => waitUntil(`${String(count)} server starts`, () => starts() >= count, WAIT_MS),
        configure: (configuration) =>
            harness.commandRegistry.execute("_typescript.configurePlugin", PLUGIN_NAME, configuration),
    };
}

describe("ExtensionHost — TypeScript server plugins, edge cases", () => {
    beforeAll(buildTypescriptLspExtension, 120_000);

    it("of several configurations sent before the server starts the last one wins", { timeout: 180_000 }, async () => {
        const fixture = await openTypescript(BUNDLED_TYPESCRIPT, { typescriptServerPlugins: [{ name: PLUGIN_NAME }] });
        await fixture.configure({ enable: true });
        await fixture.configure({ enable: false });
        await fixture.harness.host.activateByEvent("onLanguage:typescript");
        await fixture.untilStarts(1);
        await fixture.untilEntry(false);
    });

    it("a server restarted after a crash gets the stored configuration again", { timeout: 240_000 }, async () => {
        const fixture = await openTypescript(BUNDLED_TYPESCRIPT, { typescriptServerPlugins: [{ name: PLUGIN_NAME }] });
        await fixture.harness.host.activateByEvent("onLanguage:typescript");
        await fixture.untilEntry(true);
        await fixture.configure({ enable: false });
        await fixture.untilEntry(false);

        const servers = descendantPids(SERVER_CLI);
        expect(servers.length).toBeGreaterThan(0);
        for (const pid of servers) process.kill(pid, "SIGKILL");
        await waitUntil(
            "a new server process",
            () => descendantPids(SERVER_CLI).some((pid) => !servers.includes(pid)),
            WAIT_MS,
        );
        await fixture.untilEntry(false);
    });

    it(
        "malformed contributions are skipped and a valid plugin beside them still loads",
        { timeout: 180_000 },
        async () => {
            const fixture = await openTypescript(BUNDLED_TYPESCRIPT, {
                typescriptServerPlugins: [
                    null,
                    42,
                    { name: 7 },
                    { languages: ["svelte"] },
                    { name: PLUGIN_NAME, languages: "x" },
                ],
            });
            await fixture.harness.host.activateByEvent("onLanguage:typescript");
            await fixture.untilEntry(true);
        },
    );

    it("a non-array typescriptServerPlugins does not break the server", { timeout: 180_000 }, async () => {
        const fixture = await openTypescript(BUNDLED_TYPESCRIPT, { typescriptServerPlugins: { name: PLUGIN_NAME } });
        await fixture.harness.host.activateByEvent("onLanguage:typescript");
        await fixture.untilEntry(false);
    });

    it(
        "a tsserverPath set by the user counts as a workspace TypeScript even when it is the bundled one",
        { timeout: 180_000 },
        async () => {
            const fixture = await openTypescript(
                { ...BUNDLED_TYPESCRIPT, tsserverPath: TSSERVER_JS },
                { typescriptServerPlugins: [{ name: PLUGIN_NAME }] },
            );
            await fixture.harness.host.activateByEvent("onLanguage:typescript");
            await fixture.untilEntry(false);
        },
    );
});

describe("ExtensionHost — TypeScript server plugin languages", () => {
    beforeAll(buildTypescriptLspExtension, 120_000);

    it("a document in a plugin's language is served by the TypeScript client", { timeout: 180_000 }, async () => {
        const harness = await createExtensionTestHarness({
            languageService: {
                ...NULL_LANGUAGE_SERVICE,
                getLanguageIdForResource: (filePath) =>
                    filePath.endsWith(".ts") ? "typescript" : filePath.endsWith(".fxl") ? "fixturelang" : undefined,
                getLanguageDisplayName: () => undefined,
            },
            activateEvents: [],
            configuration: { diode: { lsp: { typescript: BUNDLED_TYPESCRIPT } } },
            extensions: [typescriptRegistration()],
        });
        onTestFinished(() => harness.dispose());
        harness.host.registerDeclarativeExtension({
            id: "fixture.plugin",
            manifest: {
                name: "plugin",
                publisher: "fixture",
                version: "0.0.1",
                contributes: { typescriptServerPlugins: [{ name: PLUGIN_NAME, languages: ["fixturelang"] }] },
            },
            extensionPath: PLUGIN_EXTENSION_DIR,
        });
        harness.writeFile("tsconfig.json", JSON.stringify({ compilerOptions: { strict: true } }));
        const mainPath = harness.writeFile("main.ts", "const value = 1;\n");
        harness.group.openFile(mainPath);
        await harness.host.activateByEvent("onLanguage:typescript");
        const otherPath = harness.writeFile("other.fxl", "const other = 1;\n");
        const otherUri = Uri.file(otherPath).toString();
        harness.group.openFile(otherPath);
        await until(
            "completion in the plugin's language",
            async () => {
                const result = await provideCompletions(harness, {
                    uri: otherUri,
                    languageId: "fixturelang",
                    versionId: documentVersion(harness, otherUri),
                    line: 1,
                    character: 0,
                });
                return result.items.some((item) => item.label === PLUGIN_ENTRY) ? true : null;
            },
            WAIT_MS,
        );
    });
});
