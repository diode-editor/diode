import { readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { Uri } from "../vs/base/common/uri.ts";
import type { ILanguageService } from "../vs/editor/common/languages/iLanguageService.ts";
import { NULL_LANGUAGE_SERVICE } from "../vs/editor/common/languages/iLanguageService.ts";
import type { WireMarker } from "../vs/workbench/api/common/wireTypes.ts";
import type { TextEditorPane } from "../vs/workbench/browser/parts/editor/textEditorPane.ts";
import type { IDeclarativeExtension } from "../vs/workbench/services/extensions/node/extensionRegistration.ts";
import type { IExtensionRegistration } from "../vs/workbench/services/extensions/node/iExtensionEntry.ts";

import {
    createExtensionTestHarness,
    documentVersion,
    type IExtensionHarness,
    type IExtensionHarnessOptions,
    provideCompletions,
    provideDocumentSymbols,
} from "./ExtensionTestHarness.ts";
import { buildHtmlLanguageFeatures, until } from "./HtmlLanguageFeaturesHarness.ts";

export { until };

/**
 * The built-in JSON language features (`extensions/json-language-features`: upstream's client and server, vendored)
 * in the extension harness, against the real server `build-extensions.mjs` builds.
 */

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SERVER = path.join(REPO_ROOT, "extensions/json-language-features/server/out/node/jsonServerMain.mjs");

/** The setting `main.ts` of the app passes: where the client finds the server `build-extensions.mjs` built. */
export const JSON_SERVER_CONFIGURATION = { diode: { json: { bundledServerPath: SERVER } } };

/**
 * As the language registry: `.code-snippets` are Code Snippets, `.jsonc` and the editor's own config files are JSON
 * with Comments, the rest JSON.
 */
function languageIdOf(filePath: string): string {
    if (filePath.endsWith(".code-snippets")) return "snippets";
    return filePath.endsWith(".jsonc") || path.basename(filePath) === "settings.json" ? "jsonc" : "json";
}

export const JSON_LANGUAGE_SERVICE: ILanguageService = {
    ...NULL_LANGUAGE_SERVICE,
    getLanguageIdForResource: languageIdOf,
};

/** `build-extensions.mjs` builds every builtin, the HTML and JSON servers among them. */
export const buildJsonLanguageFeatures = buildHtmlLanguageFeatures;

/** A builtin from `extensions/<name>` without its code: its manifest, its root in the repo. */
export function declarativeBuiltin(name: string): IDeclarativeExtension {
    const extensionPath = path.join(REPO_ROOT, "extensions", name);
    const manifest = JSON.parse(readFileSync(path.join(extensionPath, "package.json"), "utf8")) as Record<
        string,
        unknown
    >;
    return {
        id: `${String(manifest.publisher)}.${String(manifest.name)}`,
        manifest: manifest as IDeclarativeExtension["manifest"],
        extensionPath,
    };
}

/** A builtin with code as the app registers it: the real manifest and the main `build-extensions.mjs` compiled. */
export function builtinRegistration(name: string, activationEvents: readonly string[]): IExtensionRegistration {
    const { id, manifest, extensionPath } = declarativeBuiltin(name);
    return { id, manifest, mainPath: path.join(extensionPath, "out/extension.cjs"), activationEvents };
}

export interface IJsonDocument {
    readonly harness: IExtensionHarness;
    readonly editor: TextEditorPane;
    /** The markers last published for this document. */
    markers(): readonly WireMarker[];
    document(): { uri: string; languageId: string; versionId: number };
    /** A request at the current version of the document. */
    at(line: number, character: number): ReturnType<IJsonDocument["document"]> & { line: number; character: number };
}

export interface IOpenJsonOptions extends Omit<
    IExtensionHarnessOptions,
    "diagnosticsSink" | "languageService" | "activateEvents"
> {
    /** Files written next to the document before it opens (a local schema). */
    readonly files?: Readonly<Record<string, string>>;
    /** Runs before the document opens and activates the extension (other extensions in the catalog). */
    readonly beforeActivation?: (harness: IExtensionHarness) => void;
}

/** Opens `fileName` with `content` in a fresh harness and activates the extension for it. */
export async function openJsonDocument(
    fileName: string,
    content: string,
    options: IOpenJsonOptions = {},
): Promise<IJsonDocument> {
    const published = new Map<string, readonly WireMarker[]>();
    const harness = await createExtensionTestHarness({
        ...options,
        languageService: JSON_LANGUAGE_SERVICE,
        activateEvents: [],
        configuration: { ...options.configuration, ...JSON_SERVER_CONFIGURATION },
        extensions: [
            builtinRegistration("json-language-features", [
                "onLanguage:json",
                "onLanguage:jsonc",
                "onLanguage:snippets",
            ]),
            ...(options.extensions ?? []),
        ],
        diagnosticsSink: (_owner, resource, markers) => {
            published.set(resource, markers);
        },
    });
    options.beforeActivation?.(harness);
    for (const [name, text] of Object.entries(options.files ?? {})) harness.writeFile(name, text);
    const filePath = harness.writeFile(fileName, content);
    const uri = Uri.file(filePath).toString();
    const languageId = languageIdOf(filePath);
    harness.group.openFile(filePath);
    await harness.host.activateByEvent(`onLanguage:${languageId}`);
    const editor = harness.group.editorGroups.groups[0].getPane(0) as TextEditorPane;
    const document = () => ({ uri, languageId, versionId: documentVersion(harness, uri) });
    return {
        harness,
        editor,
        document,
        markers: () => published.get(uri) ?? [],
        at: (line, character) => ({ ...document(), line, character }),
    };
}

/** The server is up once it answers the outline of the document. */
export async function whenServerReady(doc: IJsonDocument): Promise<void> {
    await until("the server up", async () => (await provideDocumentSymbols(doc.harness, doc.document())).length > 0);
}

/** The messages of the markers, once one of them contains `expected`. */
export async function markerMessagesOnce(doc: IJsonDocument, expected: string): Promise<string[]> {
    await until(`a marker "${expected}"`, () =>
        Promise.resolve(doc.markers().some((marker) => marker.message.includes(expected))),
    );
    return doc.markers().map((marker) => marker.message);
}

/** The labels the completion offers at a position. */
export async function labelsAt(doc: IJsonDocument, line: number, character: number): Promise<string[]> {
    const { items } = await provideCompletions(doc.harness, doc.at(line, character));
    return items.map((item) => item.label);
}

/** Waits until the completion at a position offers `label`. */
export async function completesOnce(doc: IJsonDocument, line: number, character: number, label: string): Promise<void> {
    await until(`completion of ${label}`, async () => (await labelsAt(doc, line, character)).includes(label));
}
