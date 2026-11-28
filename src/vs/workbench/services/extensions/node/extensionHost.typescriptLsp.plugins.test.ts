import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    documentVersion,
    extensionFixture,
    type IExtensionHarness,
    provideCompletions,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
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

/** The server resolves TypeScript as in a workspace: the `tsserverPath` setting is a user's own TypeScript. */
const WORKSPACE_TYPESCRIPT = { serverPath: SERVER_CLI, tsserverPath: TSSERVER_JS };
/** As the app injects it (builtinConfigInjection): only the bundled server and tsserver, no user settings. */
const BUNDLED_TYPESCRIPT = { bundledServerPath: SERVER_CLI, bundledTsserverPath: TSSERVER_JS };

type Manifest = IExtensionRegistration["manifest"] & { readonly activationEvents: readonly string[] };

/** The real manifest: its activation events (`onCommand:_typescript.configurePlugin` among them) are under test. */
function typescriptRegistration(): IExtensionRegistration {
    const manifest = JSON.parse(readFileSync(path.join(EXTENSION_DIR, "package.json"), "utf8")) as Manifest;
    return {
        id: "diode.diode-lsp-typescript",
        manifest,
        mainPath: path.join(EXTENSION_DIR, "out/extension.cjs"),
        activationEvents: manifest.activationEvents,
    };
}

function pluginExtension(
    id: string,
    plugins: readonly Record<string, unknown>[],
): { id: string; manifest: IExtensionRegistration["manifest"]; extensionPath: string } {
    return {
        id,
        manifest: {
            name: id,
            publisher: "fixture",
            version: "0.0.1",
            contributes: { typescriptServerPlugins: plugins },
        },
        extensionPath: PLUGIN_EXTENSION_DIR,
    };
}

interface IPluginsFixture {
    readonly harness: IExtensionHarness;
    readonly output: string[];
    /** Labels of the global completion in `main.ts`, once the server answers with its own items. */
    labels(): Promise<string[]>;
    starts(): number;
}

async function openTypescript(
    typescript: Readonly<Record<string, unknown>>,
    plugins: readonly Record<string, unknown>[] | undefined,
    extensions: readonly IExtensionRegistration[] = [],
): Promise<IPluginsFixture> {
    const output: string[] = [];
    const harness = await createExtensionTestHarness({
        languageService: TS_LANGUAGE_SERVICE,
        activateEvents: [],
        configuration: { diode: { lsp: { typescript } } },
        outputSink: { append: (_channel, _label, _level, value) => output.push(value), show: () => undefined },
        extensions: [typescriptRegistration(), ...extensions],
    });
    if (plugins !== undefined) harness.host.registerDeclarativeExtension(pluginExtension("fixture.plugin", plugins));
    harness.writeFile("tsconfig.json", JSON.stringify({ compilerOptions: { strict: true } }));
    const mainPath = harness.writeFile("main.ts", "const value = 1;\n");
    const mainUri = Uri.file(mainPath).toString();
    harness.group.openFile(mainPath);
    const labels = async (): Promise<string[]> => {
        const deadline = Date.now() + WAIT_MS;
        for (;;) {
            const result = await provideCompletions(harness, {
                uri: mainUri,
                languageId: "typescript",
                versionId: documentVersion(harness, mainUri),
                line: 1,
                character: 0,
            });
            const found = result.items.map((item) => item.label);
            if (found.includes("value")) return found;
            if (Date.now() > deadline) throw new Error("no completion from the server");
            await settle(300);
        }
    };
    const starts = (): number => output.filter((line) => line.includes("language server started")).length;
    return { harness, output, labels, starts };
}

/**
 * The server runs a syntax tsserver beside the semantic one, and while the project loads the syntax one answers
 * completion. `configurePlugin` goes to the semantic one only (upstream routes it the same way), so an entry the
 * configuration turned off may show for a moment: absence is awaited, not sampled.
 */
async function untilLabels(
    fixture: IPluginsFixture,
    what: string,
    accept: (labels: string[]) => boolean,
): Promise<void> {
    const deadline = Date.now() + WAIT_MS;
    while (!accept(await fixture.labels())) {
        if (Date.now() > deadline) throw new Error(`until(${what}) timed out`);
        await settle(300);
    }
}

async function untilStarts(fixture: IPluginsFixture, count: number): Promise<void> {
    const deadline = Date.now() + WAIT_MS;
    while (fixture.starts() < count) {
        if (Date.now() > deadline) throw new Error(`the server did not start ${String(count)} times`);
        await settle(200);
    }
}

describe("ExtensionHost — TypeScript server plugins from contributes.typescriptServerPlugins", () => {
    beforeAll(buildTypescriptLspExtension, 120_000);

    it(
        "bundled TypeScript loads a plugin; configurePlugin turns it off without a restart",
        { timeout: 180_000 },
        async () => {
            const fixture = await openTypescript(BUNDLED_TYPESCRIPT, [{ name: PLUGIN_NAME }]);
            try {
                await fixture.harness.host.activateByEvent("onLanguage:typescript");
                await untilLabels(fixture, "the plugin's entry", (labels) => labels.includes(PLUGIN_ENTRY));

                await fixture.harness.commandRegistry.execute("_typescript.configurePlugin", PLUGIN_NAME, {
                    enable: false,
                });
                await untilLabels(fixture, "the entry gone", (labels) => !labels.includes(PLUGIN_ENTRY));
                expect(fixture.starts()).toBe(1);
            } finally {
                await fixture.harness.dispose();
            }
        },
    );

    it("a workspace TypeScript loads only a plugin enabled for workspace versions", { timeout: 180_000 }, async () => {
        const off = await openTypescript(WORKSPACE_TYPESCRIPT, [{ name: PLUGIN_NAME }]);
        try {
            await off.harness.host.activateByEvent("onLanguage:typescript");
            expect(await off.labels()).not.toContain(PLUGIN_ENTRY);
        } finally {
            await off.harness.dispose();
        }
        const on = await openTypescript(WORKSPACE_TYPESCRIPT, [
            { name: PLUGIN_NAME, enableForWorkspaceTypeScriptVersions: true },
        ]);
        try {
            await on.harness.host.activateByEvent("onLanguage:typescript");
            await untilLabels(on, "the plugin's entry", (labels) => labels.includes(PLUGIN_ENTRY));
        } finally {
            await on.harness.dispose();
        }
    });

    it(
        "a configuration sent before the server exists activates the extension and applies once it is up",
        { timeout: 180_000 },
        async () => {
            const fixture = await openTypescript(BUNDLED_TYPESCRIPT, [{ name: PLUGIN_NAME }]);
            try {
                expect(fixture.harness.host.hasExtension("diode.diode-lsp-typescript")).toBe(false);
                // The command returns at once: it does not wait for the server.
                await fixture.harness.commandRegistry.execute("_typescript.configurePlugin", PLUGIN_NAME, {
                    enable: false,
                });
                expect(fixture.harness.host.hasExtension("diode.diode-lsp-typescript")).toBe(true);
                await untilStarts(fixture, 1);
                await untilLabels(fixture, "the entry gone", (labels) => !labels.includes(PLUGIN_ENTRY));
            } finally {
                await fixture.harness.dispose();
            }
        },
    );

    it(
        "installing a plugin restarts the server and keeps the configurations; an extension without plugins does not",
        { timeout: 240_000 },
        async () => {
            const fixture = await openTypescript(BUNDLED_TYPESCRIPT, undefined);
            try {
                await fixture.harness.host.activateByEvent("onLanguage:typescript");
                expect(await fixture.labels()).not.toContain(PLUGIN_ENTRY);

                fixture.harness.host.registerDeclarativeExtension(pluginExtension("fixture.none", []));
                fixture.harness.host.registerDeclarativeExtension(
                    pluginExtension("fixture.plugin", [{ name: PLUGIN_NAME }]),
                );
                await untilStarts(fixture, 2);
                await untilLabels(fixture, "the entry after install", (labels) => labels.includes(PLUGIN_ENTRY));
                expect(fixture.output.filter((line) => line.includes("plugins changed"))).toHaveLength(1);

                await fixture.harness.commandRegistry.execute("_typescript.configurePlugin", PLUGIN_NAME, {
                    enable: false,
                });
                await untilLabels(fixture, "the entry gone", (labels) => !labels.includes(PLUGIN_ENTRY));

                // A second plugin restarts the server again: the stored configuration reaches the new one.
                fixture.harness.host.registerDeclarativeExtension(
                    pluginExtension("fixture.other", [{ name: "diode-fixture-missing-plugin" }]),
                );
                await untilStarts(fixture, 3);
                await untilLabels(
                    fixture,
                    "the entry gone after the restart",
                    (labels) => !labels.includes(PLUGIN_ENTRY),
                );
            } finally {
                await fixture.harness.dispose();
            }
        },
    );

    it("getAPI(0) of the extension found by the upstream id configures the plugin", { timeout: 180_000 }, async () => {
        const fixture = await openTypescript(
            BUNDLED_TYPESCRIPT,
            [{ name: PLUGIN_NAME }],
            [{ ...extensionFixture("test.apiClient", "configuresTsPluginThroughApi.cjs"), activationEvents: ["*"] }],
        );
        try {
            await fixture.harness.host.activateByEvent("onLanguage:typescript");
            await fixture.harness.host.activateByEvent("*");
            await untilLabels(fixture, "the plugin's entry", (labels) => labels.includes(PLUGIN_ENTRY));
            await expect(
                fixture.harness.commandRegistry.execute("test.configureTsPluginThroughApi", PLUGIN_NAME, {
                    enable: false,
                }),
            ).resolves.toEqual({ id: "diode.diode-lsp-typescript", apiV1: "undefined" });
            await untilLabels(fixture, "the entry gone", (labels) => !labels.includes(PLUGIN_ENTRY));
        } finally {
            await fixture.harness.dispose();
        }
    });

    it(
        "with the server switched off the command and the API answer and send nothing",
        { timeout: 60_000 },
        async () => {
            const fixture = await openTypescript(
                { ...BUNDLED_TYPESCRIPT, enabled: false },
                [{ name: PLUGIN_NAME }],
                [
                    {
                        ...extensionFixture("test.apiClient", "configuresTsPluginThroughApi.cjs"),
                        activationEvents: ["*"],
                    },
                ],
            );
            try {
                await fixture.harness.commandRegistry.execute("_typescript.configurePlugin", PLUGIN_NAME, {
                    enable: false,
                });
                await fixture.harness.host.activateByEvent("*");
                await expect(
                    fixture.harness.commandRegistry.execute("test.configureTsPluginThroughApi", PLUGIN_NAME, {}),
                ).resolves.toEqual({ id: "diode.diode-lsp-typescript", apiV1: "undefined" });
                expect(fixture.starts()).toBe(0);
            } finally {
                await fixture.harness.dispose();
            }
        },
    );
});
