import { readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { Uri } from "../vs/base/common/uri.ts";
import type { ILanguageService } from "../vs/editor/common/languages/iLanguageService.ts";
import { NULL_LANGUAGE_SERVICE } from "../vs/editor/common/languages/iLanguageService.ts";
import type { WireMarker } from "../vs/workbench/api/common/wireTypes.ts";
import type { TextEditorPane } from "../vs/workbench/browser/parts/editor/textEditorPane.ts";
import type { IExtensionRegistration } from "../vs/workbench/services/extensions/node/iExtensionEntry.ts";

import {
    createExtensionTestHarness,
    documentVersion,
    type IExtensionHarness,
    type IExtensionHarnessOptions,
} from "./ExtensionTestHarness.ts";
import { buildHtmlLanguageFeatures } from "./HtmlLanguageFeaturesHarness.ts";

export { until } from "./HtmlLanguageFeaturesHarness.ts";

/**
 * The built-in JSON language features (`extensions/json-language-features`: upstream's client and server, vendored)
 * in the extension harness, against the real server `build-extensions.mjs` builds.
 */

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const EXTENSION_DIR = path.join(REPO_ROOT, "extensions/json-language-features");
const SERVER = path.join(EXTENSION_DIR, "server/out/node/jsonServerMain.mjs");

/** The setting `main.ts` of the app passes: where the client finds the server `build-extensions.mjs` built. */
export const JSON_SERVER_CONFIGURATION = { diode: { json: { bundledServerPath: SERVER } } };

/** As the language registry: `.jsonc` and the editor's own config files are JSON with Comments, the rest JSON. */
function languageIdOf(filePath: string): string {
    return filePath.endsWith(".jsonc") || path.basename(filePath) === "settings.json" ? "jsonc" : "json";
}

const JSON_LANGUAGE_SERVICE: ILanguageService = {
    ...NULL_LANGUAGE_SERVICE,
    getLanguageIdForResource: languageIdOf,
};

/** `build-extensions.mjs` builds every builtin, the HTML and JSON servers among them. */
export const buildJsonLanguageFeatures = buildHtmlLanguageFeatures;

/** The builtin as the app registers it: the real manifest, activated by `onLanguage:json`/`onLanguage:jsonc`. */
export function jsonLanguageFeaturesRegistration(): IExtensionRegistration {
    const manifest = JSON.parse(readFileSync(path.join(EXTENSION_DIR, "package.json"), "utf8")) as Record<
        string,
        unknown
    >;
    return {
        id: "vscode.json-language-features",
        manifest: manifest as IExtensionRegistration["manifest"],
        mainPath: path.join(EXTENSION_DIR, "out/extension.cjs"),
        activationEvents: ["onLanguage:json", "onLanguage:jsonc", "onLanguage:snippets"],
    };
}

export interface IJsonDocument {
    readonly harness: IExtensionHarness;
    readonly editor: TextEditorPane;
    readonly uri: string;
    readonly languageId: string;
    /** The markers last published for this document, with the collection that published them. */
    markers(): readonly IOwnedMarker[];
    /** A request at the current version of the document. */
    at(
        line: number,
        character: number,
    ): {
        uri: string;
        languageId: string;
        versionId: number;
        line: number;
        character: number;
    };
    document(): { uri: string; languageId: string; versionId: number };
}

export interface IOwnedMarker extends WireMarker {
    readonly owner: string;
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
    const published = new Map<string, readonly IOwnedMarker[]>();
    const harness = await createExtensionTestHarness({
        ...options,
        languageService: JSON_LANGUAGE_SERVICE,
        activateEvents: [],
        configuration: { ...options.configuration, ...JSON_SERVER_CONFIGURATION },
        extensions: [jsonLanguageFeaturesRegistration(), ...(options.extensions ?? [])],
        diagnosticsSink: (owner, resource, markers) => {
            published.set(
                resource,
                markers.map((marker) => ({ ...marker, owner })),
            );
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
        uri,
        languageId,
        document,
        markers: () => published.get(uri) ?? [],
        at: (line, character) => ({ ...document(), line, character }),
    };
}
