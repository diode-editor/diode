import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it, onTestFinished } from "vitest";

import { until } from "../../../../../TestUtils/basedpyrightFixture.ts";
import {
    createExtensionTestHarness,
    documentVersion,
    extensionFixture,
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

/** The server resolves TypeScript as in a workspace: the `tsserverPath` setting is a user's own TypeScript. */
const WORKSPACE_TYPESCRIPT = { serverPath: SERVER_CLI, tsserverPath: TSSERVER_JS };
/** As the app injects it (builtinConfigInjection): only the bundled server and tsserver, no user settings. */
const BUNDLED_TYPESCRIPT = { bundledServerPath: SERVER_CLI, bundledTsserverPath: TSSERVER_JS };

/** Configures the plugin the way lit-plugin and styled-components do: the upstream id and its `getAPI(0)`. */
const API_CLIENT: IExtensionRegistration = {
    ...extensionFixture("test.apiClient", "configuresTsPluginThroughApi.cjs"),
    activationEvents: ["*"],
};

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
    /**
     * Waits for the plugin's completion entry in `main.ts` to show or to be gone. The server runs a syntax tsserver
     * beside the semantic one, and while the project loads the syntax one answers completion. `configurePlugin` goes
     * to the semantic one only (upstream routes it the same way), so a turned-off entry may show for a moment:
     * absence is awaited, not sampled.
     */
    untilEntry(present: boolean): Promise<void>;
    untilStarts(count: number): Promise<void>;
    starts(): number;
    configure(configuration: unknown): Promise<unknown>;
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
    onTestFinished(() => harness.dispose());
    if (plugins !== undefined) harness.host.registerDeclarativeExtension(pluginExtension("fixture.plugin", plugins));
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
                    // The server's own items: a list without them is not an answer yet.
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

describe("ExtensionHost — TypeScript server plugins from contributes.typescriptServerPlugins", () => {
    beforeAll(buildTypescriptLspExtension, 120_000);

    it(
        "bundled TypeScript loads a plugin; the command and getAPI(0) of the upstream id configure it without a restart",
        { timeout: 180_000 },
        async () => {
            const fixture = await openTypescript(BUNDLED_TYPESCRIPT, [{ name: PLUGIN_NAME }], [API_CLIENT]);
            await fixture.harness.host.activateByEvent("onLanguage:typescript");
            await fixture.harness.host.activateByEvent("*");
            await fixture.untilEntry(true);

            await fixture.configure({ enable: false });
            await fixture.untilEntry(false);

            await expect(
                fixture.harness.commandRegistry.execute("test.configureTsPluginThroughApi", PLUGIN_NAME, {
                    enable: true,
                }),
            ).resolves.toEqual({ id: "diode.diode-lsp-typescript", apiV1: "undefined" });
            await fixture.untilEntry(true);
            expect(fixture.starts()).toBe(1);
        },
    );

    it("a workspace TypeScript loads only a plugin enabled for workspace versions", { timeout: 180_000 }, async () => {
        const off = await openTypescript(WORKSPACE_TYPESCRIPT, [{ name: PLUGIN_NAME }]);
        await off.harness.host.activateByEvent("onLanguage:typescript");
        await off.untilEntry(false);

        const on = await openTypescript(WORKSPACE_TYPESCRIPT, [
            { name: PLUGIN_NAME, enableForWorkspaceTypeScriptVersions: true },
        ]);
        await on.harness.host.activateByEvent("onLanguage:typescript");
        await on.untilEntry(true);
    });

    it(
        "a configuration sent before the server exists activates the extension and applies once it is up",
        { timeout: 180_000 },
        async () => {
            const fixture = await openTypescript(BUNDLED_TYPESCRIPT, [{ name: PLUGIN_NAME }]);
            expect(fixture.harness.host.hasExtension("diode.diode-lsp-typescript")).toBe(false);
            // The command returns at once: it does not wait for the server.
            await fixture.configure({ enable: false });
            expect(fixture.harness.host.hasExtension("diode.diode-lsp-typescript")).toBe(true);
            await fixture.untilStarts(1);
            await fixture.untilEntry(false);
        },
    );

    it(
        "installing a plugin restarts the server and keeps the configurations; an extension without plugins does not",
        { timeout: 240_000 },
        async () => {
            const fixture = await openTypescript(BUNDLED_TYPESCRIPT, undefined);
            await fixture.harness.host.activateByEvent("onLanguage:typescript");
            await fixture.untilEntry(false);

            fixture.harness.host.registerDeclarativeExtension(pluginExtension("fixture.none", []));
            fixture.harness.host.registerDeclarativeExtension(
                pluginExtension("fixture.plugin", [{ name: PLUGIN_NAME }]),
            );
            await fixture.untilStarts(2);
            await fixture.untilEntry(true);
            expect(fixture.output.filter((line) => line.includes("plugins changed"))).toHaveLength(1);

            await fixture.configure({ enable: false });
            await fixture.untilEntry(false);

            // A second plugin restarts the server again: the stored configuration reaches the new one.
            fixture.harness.host.registerDeclarativeExtension(
                pluginExtension("fixture.other", [{ name: "diode-fixture-missing-plugin" }]),
            );
            await fixture.untilStarts(3);
            await fixture.untilEntry(false);
        },
    );

    it(
        "with the server switched off the command and the API answer and send nothing",
        { timeout: 60_000 },
        async () => {
            const fixture = await openTypescript(
                { ...BUNDLED_TYPESCRIPT, enabled: false },
                [{ name: PLUGIN_NAME }],
                [API_CLIENT],
            );
            await fixture.configure({ enable: false });
            await fixture.harness.host.activateByEvent("*");
            await expect(
                fixture.harness.commandRegistry.execute("test.configureTsPluginThroughApi", PLUGIN_NAME, {}),
            ).resolves.toEqual({ id: "diode.diode-lsp-typescript", apiV1: "undefined" });
            expect(fixture.starts()).toBe(0);
        },
    );
});
