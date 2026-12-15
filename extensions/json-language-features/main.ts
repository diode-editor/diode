// Built-in JSON language features: upstream's `vscode.json-language-features`. `client/src/` and `server/src/` are a
// vendored copy (scripts/import-vscode-editor.mjs); this file stands in for upstream's `client/src/node/jsonClientMain.ts`,
// which finds the server next to its own package.json on disk. A builtin has no files on disk: the server is bundled
// into `ts-server.bundle` and the host hands its path in as a setting default (`builtinConfigInjection` in diode's
// main.ts). `getSchemaRequestService` follows upstream's text. Telemetry is not wired: diode sends none.
import { existsSync, promises as fs } from "node:fs";
import * as path from "node:path";

import { getErrorStatusDescription, type Headers, xhr, type XHRResponse } from "request-light";
import * as vscode from "vscode";
import { LanguageClient, type ServerOptions, TransportKind } from "vscode-languageclient/node";

import {
    type AsyncDisposable,
    type ISchemaAssociation,
    type LanguageClientConstructor,
    languageServerDescription,
    type SchemaRequestService,
    startClient,
} from "./client/src/jsonClient.ts";
import { JSONSchemaCache } from "./client/src/node/schemaCache.ts";
import { dropSchemasUnder, SCHEMA_ASSOCIATIONS_METHOD } from "./lib/schemaAssociations.ts";
import { DID_OPEN_METHOD, snippetsAsJsonc } from "./lib/snippetsAsJsonc.ts";

/** The bundle is unpacked when extensions start; the first json document can activate the client before that ends. */
const BUNDLED_WAIT_MS = 5_000;
const BUNDLED_POLL_MS = 100;

let client: AsyncDisposable | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    const logOutputChannel = vscode.window.createOutputChannel(languageServerDescription, { log: true });
    context.subscriptions.push(logOutputChannel);

    const serverModule = vscode.workspace.getConfiguration("diode.json").get<string>("bundledServerPath", "");
    await waitForFile(serverModule, BUNDLED_WAIT_MS);

    // Upstream's options: a node module over IPC. `fork` runs it with the extension host's `process.execPath`: real
    // node in dev, the diode binary in node mode under SEA (the host process carries `DIODE_RUN_AS_NODE`).
    const serverOptions: ServerOptions = { module: serverModule, transport: TransportKind.ipc };
    const newLanguageClient: LanguageClientConstructor = (id, name, clientOptions) =>
        new LanguageClient(id, name, serverOptions, {
            ...clientOptions,
            middleware: {
                ...clientOptions.middleware,
                sendNotification: (type, next, params) => {
                    const method = typeof type === "string" ? type : type.method;
                    if (method === DID_OPEN_METHOD) return next(type, snippetsAsJsonc(params));
                    if (method !== SCHEMA_ASSOCIATIONS_METHOD || !Array.isArray(params)) return next(type, params);
                    const { kept, dropped } = dropSchemasUnder(params as ISchemaAssociation[], missingExtensionRoots());
                    if (dropped.length > 0) {
                        logOutputChannel.info(
                            `Schemas inside builtin extensions are not on disk, not associated: ${dropped.map((a) => a.uri).join(", ")}`,
                        );
                    }
                    return next(type, kept as typeof params);
                },
            },
        });
    const timer = {
        setTimeout(callback: (...args: unknown[]) => void, ms: number, ...args: unknown[]): vscode.Disposable {
            const handle = setTimeout(callback, ms, ...args);
            return {
                dispose: () => {
                    clearTimeout(handle);
                },
            };
        },
    };

    // Passes the location of the localization bundle to the server, as upstream.
    process.env.VSCODE_L10N_BUNDLE_LOCATION = vscode.l10n.uri?.toString() ?? "";

    const schemaRequests = await getSchemaRequestService(context, logOutputChannel);

    client = await startClient(context, newLanguageClient, { schemaRequests, timer, logOutputChannel });
}

export async function deactivate(): Promise<void> {
    await client?.dispose();
    client = undefined;
}

async function waitForFile(filePath: string, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (filePath !== "" && !existsSync(filePath) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, BUNDLED_POLL_MS));
    }
}

/** Roots of builtins: virtual `/extensions/<name>/out`, their code comes from the bundle (lib/schemaAssociations.ts). */
function missingExtensionRoots(): string[] {
    return vscode.extensions.allAcrossExtensionHosts
        .map((extension) => extension.extensionUri)
        .filter((uri) => uri.scheme === "file" && !existsSync(uri.fsPath))
        .map((uri) => uri.toString());
}

const retryTimeoutInHours = 2 * 24; // 2 days

/** Upstream's `getSchemaRequestService` (`client/src/node/jsonClientMain.ts`). */
async function getSchemaRequestService(
    context: vscode.ExtensionContext,
    log: vscode.LogOutputChannel,
): Promise<SchemaRequestService> {
    let cache: JSONSchemaCache | undefined;
    const globalStorage = context.globalStorageUri;

    let clearCache: (() => Promise<string[]>) | undefined;
    if (globalStorage.scheme === "file") {
        const schemaCacheLocation = path.join(globalStorage.fsPath, "json-schema-cache");
        await fs.mkdir(schemaCacheLocation, { recursive: true });

        const schemaCache = new JSONSchemaCache(schemaCacheLocation, context.globalState);
        log.trace(`[json schema cache] initial state: ${JSON.stringify(schemaCache.getCacheInfo(), null, " ")}`);
        cache = schemaCache;
        clearCache = async () => {
            const cachedSchemas = await schemaCache.clearCache();
            log.trace(`[json schema cache] cache cleared. Previously cached schemas: ${cachedSchemas.join(", ")}`);
            return cachedSchemas;
        };
    }

    const isXHRResponse = (error: unknown): error is XHRResponse =>
        typeof (error as XHRResponse | undefined)?.status === "number";

    const request = async (uri: string, etag?: string): Promise<string> => {
        const headers: Headers = {
            "Accept-Encoding": "gzip, deflate",
            "User-Agent": `${vscode.env.appName} (${vscode.env.appHost})`,
        };
        if (etag !== undefined && etag !== "") {
            headers["If-None-Match"] = etag;
        }
        try {
            log.trace(`[json schema cache] Requesting schema ${uri} etag ${String(etag)}...`);

            const response = await xhr({ url: uri, followRedirects: 5, headers });
            if (cache) {
                const responseEtag = response.headers.etag;
                if (typeof responseEtag === "string") {
                    log.trace(`[json schema cache] Storing schema ${uri} etag ${responseEtag} in cache`);
                    await cache.putSchema(uri, responseEtag, response.responseText);
                } else {
                    log.trace(`[json schema cache] Response: schema ${uri} no etag`);
                }
            }
            return response.responseText;
        } catch (error: unknown) {
            if (isXHRResponse(error)) {
                if (error.status === 304 && etag !== undefined && etag !== "" && cache) {
                    log.trace(`[json schema cache] Response: schema ${uri} unchanged etag ${etag}`);

                    const content = await cache.getSchema(uri, etag, true);
                    if (content !== undefined) {
                        log.trace(`[json schema cache] Get schema ${uri} etag ${etag} from cache`);
                        return content;
                    }
                    return request(uri);
                }

                let status = getErrorStatusDescription(error.status);
                if (status !== "" && error.responseText !== "") {
                    status = `${status}\n${error.responseText.substring(0, 200)}`;
                }
                if (status === "") {
                    // Upstream's `error.toString()` gives "[object Object]" for a response: its status says more.
                    status = String(error.status);
                }
                log.trace(`[json schema cache] Respond schema ${uri} error ${status}`);

                // Upstream throws the string: the client puts `e.toString()` in the diagnostic.
                // eslint-disable-next-line @typescript-eslint/only-throw-error
                throw status;
            }
            throw error;
        }
    };

    return {
        getContent: async (uri: string) => {
            if (cache && /^https?:\/\/(json|www)\.schemastore\.org\//.test(uri)) {
                const content = await cache.getSchemaIfUpdatedSince(uri, retryTimeoutInHours);
                if (content !== undefined) {
                    if (log.logLevel === vscode.LogLevel.Trace) {
                        log.trace(
                            `[json schema cache] Schema ${uri} from cache without request (last accessed ${String(cache.getLastUpdatedInHours(uri))} hours ago)`,
                        );
                    }
                    return content;
                }
            }
            return request(uri, cache?.getETag(uri));
        },
        clearCache,
    };
}
