import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { assertReturnsDefined } from "../vs/base/common/assert.ts";
import type { ILanguageService } from "../vs/editor/common/languages/iLanguageService.ts";
import { NULL_LANGUAGE_SERVICE } from "../vs/editor/common/languages/iLanguageService.ts";
import {
    ConfigurationRegistry,
    type IConfigurationPropertySchema,
} from "../vs/platform/configuration/common/configurationRegistry.ts";
import { InMemoryConfigurationService } from "../vs/platform/configuration/common/inMemoryConfigurationService.ts";
import type { TextEditorPane } from "../vs/workbench/browser/parts/editor/textEditorPane.ts";
import type { IExtensionRegistration } from "../vs/workbench/services/extensions/node/iExtensionEntry.ts";

import { createExtensionTestHarness, type IExtensionHarness } from "./ExtensionTestHarness.ts";
import { type IFoldersWindow, openFoldersWindow } from "./foldersWindow.ts";

const require_ = createRequire(import.meta.url);
const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const EXTENSION_DIR = path.join(REPO_ROOT, "extensions/diode-lsp-typescript");
const SERVER_CLI = require_.resolve("typescript-language-server/lib/cli.mjs");
const TSSERVER_JS = require_.resolve("typescript/lib/tsserver.js");

const LANGUAGE_SERVICE: ILanguageService = {
    ...NULL_LANGUAGE_SERVICE,
    getLanguageIdForResource: (filePath) => {
        if (filePath.endsWith(".tsx")) return "typescriptreact";
        return filePath.endsWith(".js") ? "javascript" : "typescript";
    },
};

type ContributedManifest = IExtensionRegistration["manifest"] & {
    readonly contributes: {
        readonly configuration: { readonly properties: Record<string, IConfigurationPropertySchema> };
    };
};

/** The real manifest: a setting it does not declare has no default, and the tests start from the defaults. */
function readManifest(): ContributedManifest {
    return JSON.parse(readFileSync(path.join(EXTENSION_DIR, "package.json"), "utf8")) as ContributedManifest;
}

/** As the app injects them (builtinConfigInjection): only the bundled server and tsserver, no user settings. */
export const BUNDLED_TYPESCRIPT = { bundledServerPath: SERVER_CLI, bundledTsserverPath: TSSERVER_JS };
/** The server resolves TypeScript as in a workspace: the `tsserverPath` setting is a user's own TypeScript. */
export const WORKSPACE_TYPESCRIPT = { serverPath: SERVER_CLI, tsserverPath: TSSERVER_JS };

/** The real manifest: its activation events (`onCommand:_typescript.configurePlugin` among them) are under test. */
export function typescriptLspRegistration(): IExtensionRegistration {
    const manifest = readManifest() as ContributedManifest & { readonly activationEvents: readonly string[] };
    return {
        id: "diode.diode-lsp-typescript",
        manifest,
        mainPath: path.join(EXTENSION_DIR, "out/extension.cjs"),
        activationEvents: manifest.activationEvents,
    };
}

export async function buildTypescriptLspExtension(): Promise<void> {
    const { buildExtensions } = (await import(new URL("../../scripts/build-extensions.mjs", import.meta.url).href)) as {
        buildExtensions: (options: { repoRoot: string }) => Promise<unknown>;
    };
    await buildExtensions({ repoRoot: REPO_ROOT });
}

export interface ITypescriptLspFixture {
    readonly harness: IExtensionHarness;
    readonly editor: TextEditorPane;
    /** Live: a write reaches the extension as `onDidChangeConfiguration`. */
    readonly settings: InMemoryConfigurationService;
    frame(): string;
}

/** The built-in extension with the live server over `fileName`, opened in the editor. */
export async function openInTypescriptLsp(
    fileName: string,
    source: string,
    settings: Readonly<Record<string, unknown>> = {},
): Promise<ITypescriptLspFixture> {
    const manifest = readManifest();
    const registry = new ConfigurationRegistry();
    registry.registerConfiguration({
        id: "diode-lsp-typescript",
        properties: manifest.contributes.configuration.properties,
    });
    const service = new InMemoryConfigurationService(
        registry,
        {
            "diode.lsp.typescript.serverPath": SERVER_CLI,
            "diode.lsp.typescript.tsserverPath": TSSERVER_JS,
            ...settings,
        },
        {},
    );
    const harness = await createExtensionTestHarness({
        languageService: LANGUAGE_SERVICE,
        activateEvents: [],
        extensionConfigurationService: service,
        extensions: [
            {
                id: "diode.diode-lsp-typescript",
                manifest,
                mainPath: path.join(EXTENSION_DIR, "out/extension.cjs"),
                activationEvents: ["onLanguage:typescript", "onLanguage:javascript"],
            },
        ],
    });
    harness.writeFile(
        "tsconfig.json",
        JSON.stringify({ compilerOptions: { strict: true, allowJs: true, jsx: "preserve" } }),
    );
    harness.group.openFile(harness.writeFile(fileName, source));
    const editor = assertReturnsDefined(harness.group.getActiveEditor());
    await harness.host.activateByEvent(fileName.endsWith(".js") ? "onLanguage:javascript" : "onLanguage:typescript");
    const frame = (): string => {
        harness.app.render();
        return harness.app.backend.screenToString();
    };
    return { harness, editor, settings: service, frame };
}

/** The built-in extension over the folders of a `.code-workspace`, with the real `.diode/settings.json` of each. */
export function openTypescriptFolders(
    files: Readonly<Record<string, string>>,
    folders: readonly string[],
): Promise<IFoldersWindow> {
    return openFoldersWindow({
        files,
        folders,
        extension: typescriptLspRegistration(),
        languageService: LANGUAGE_SERVICE,
        activationEvent: "onLanguage:typescript",
        userSettings: {
            "diode.lsp.typescript.serverPath": SERVER_CLI,
            "diode.lsp.typescript.tsserverPath": TSSERVER_JS,
        },
    });
}
