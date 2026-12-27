import * as nodePath from "node:path";

import type * as vscode from "vscode";

import { CancellationTokenNone } from "../../../base/common/cancellation.ts";
import { toDisposable } from "../../../base/common/lifecycle.ts";
import { UriUtils } from "../../../base/common/uri.ts";
import { detectEndOfLine, EndOfLine as CoreEndOfLine } from "../../../editor/common/core/endOfLine.ts";
import { decodeBuffer } from "../../../editor/common/model/encoding.ts";
import type { IConfigurationOverrides } from "../../../platform/configuration/common/iConfigurationService.ts";
import { UNTITLED_WORKSPACE_LABEL, workspaceFileLabel } from "../../../platform/workspace/common/workspaceFile.ts";
import { findWorkspaceFolder } from "../../../platform/workspace/common/workspaceFolder.ts";
import {
    excludeReaderFor,
    filesExcludeGlobs,
    readFollowSymlinks,
    watcherExcludeGlobs,
} from "../../common/configuration/excludeSettings.ts";
import {
    decodeForResource,
    defaultUtf8Directories,
    encodeForResource,
    type IEncodingContext,
} from "../../services/textfile/common/encodingOracle.ts";

import { implementsApi } from "./apiSurface.ts";
import { ExtHostTextDocument } from "./extHostDocuments.ts";
import { ExtHostFileOperations } from "./extHostFileOperations.ts";
import { serializeWillSaveTextEdit, serializeWorkspaceEdit } from "./extHostTypeConverters.ts";
import { createFileSystemNamespace, SubprocessFileSystemProviders } from "./fileSystemNamespace.ts";
import {
    providerWatchTarget,
    resolveGlobPattern,
    SubprocessFileSystemWatchers,
    watchProviderFiles,
} from "./fileWatcherNamespace.ts";
import { SubprocessTextDocumentContentProviders } from "./subprocessTextDocumentContentProviders.ts";
import type { IVscodeHostContext } from "./vscodeHostContext.ts";
import {
    ConfigurationTarget,
    DisposableImpl,
    EndOfLine,
    EventEmitter,
    FilePermission,
    FileSystemError,
    TextDocumentSaveReason,
    TextEdit,
    Uri,
    WorkspaceEdit,
} from "./vscodeTypes.ts";
import {
    type IWireApplyWorkspaceEditParams,
    type IWireDocumentLanguage,
    type IWireFileStat,
    type IWireReadFileResult,
    type IWireSaveParams,
    type IWireTextContentResult,
    type IWireWorkspaceFolder,
    parseWireDocumentChangedEvent,
    parseWireDocumentSyncSnapshot,
    parseWireWatcherEvents,
    type WireConfigurationTarget,
    type WireTextEdit,
} from "./wireTypes.ts";
import type { WorkspaceConfigStore } from "./workspaceConfigStore.ts";
import { ExtHostWorkspaceFolders, type IExtHostWorkspaceFolder } from "./workspaceFoldersUpdate.ts";

/** For each waitUntil thenable separately. */
const WILL_SAVE_LISTENER_TIMEOUT_MS = 1500;

/** A string pattern searches all workspace folders. */
function findFilesBases(
    include: unknown,
    workspaceFolders: readonly IExtHostWorkspaceFolder[],
): { base: string; pattern: string }[] {
    if (typeof include === "string") {
        return workspaceFolders.map((folder) => ({ base: folder.uri.fsPath, pattern: include }));
    }
    const resolved = resolveGlobPattern(include);
    return resolved === null ? [] : [{ base: resolved.base, pattern: resolved.pattern }];
}

/**
 * `undefined` means `files.exclude` only, without `search.exclude` (per the contract);
 * `null` means nothing; no explicit branch needed: `resolveGlobPattern` returns `null` for it.
 * A `RelativePattern` is matched against the SEARCH base — the traversal has no second root.
 */
function findFilesExcludes(exclude: unknown, base: string, configStore: WorkspaceConfigStore): readonly string[] {
    if (exclude === undefined) return filesExcludeGlobs(excludeReaderFor(configStore, Uri.file(base)));
    const pattern = typeof exclude === "string" ? exclude : resolveGlobPattern(exclude)?.pattern;
    // Stryker disable next-line ArrayDeclaration: equivalent mutant — "no patterns" and "a pattern matching no path" are indistinguishable for the traversal; the contract itself ("a garbage exclude excludes nothing") is covered by a test
    return pattern === undefined ? [] : [pattern];
}

function listenerTimeout(): Promise<readonly TextEdit[]> {
    return new Promise((resolve) => {
        const timer = setTimeout(() => {
            resolve([]);
        }, WILL_SAVE_LISTENER_TIMEOUT_MS);
        timer.unref();
    });
}

function naiveEvent<T = never>(): vscode.Event<T> {
    return new EventEmitter<T>().event;
}

/** Not `naiveEvent<void>()`: `void` cannot be an explicit type argument of a call (lint). */
function naiveVoidEvent(): vscode.Event<void> {
    return naiveEvent();
}

interface IWireWillSaveParams {
    readonly uri: string;
    readonly languageId?: string;
    readonly isDirty?: boolean;
    readonly version?: number;
    readonly reason?: number;
    /** `vscode.EndOfLine`: 1=LF, 2=CRLF. */
    readonly eol?: number;
    readonly encoding?: string;
}

interface IUntitledDocumentOptions {
    readonly content?: string;
    readonly language?: string;
    readonly encoding?: string;
}

/** As upstream: a `Uri`, a `TextDocument`, a `WorkspaceFolder`, `{ uri, languageId }`, `{ languageId }`; `null` is "no resource". */
function scopeToOverrides(scope: unknown): IConfigurationOverrides | undefined {
    if (scope instanceof Uri) return { resource: scope };
    if (scope === null) return {};
    if (typeof scope !== "object") return undefined;
    const { uri, languageId } = scope as { readonly uri?: unknown; readonly languageId?: unknown };
    const resource = uri instanceof Uri ? uri : undefined;
    const overrideIdentifier = typeof languageId === "string" ? languageId : undefined;
    if (resource === undefined && overrideIdentifier === undefined) return undefined;
    return { resource, overrideIdentifier };
}

/** `undefined` means no target given; the host infers it. */
function parseConfigurationTarget(arg: unknown): WireConfigurationTarget | undefined {
    if (typeof arg === "boolean") return arg ? "user" : "workspace";
    switch (arg) {
        case ConfigurationTarget.Global:
            return "user";
        case ConfigurationTarget.Workspace:
            return "workspace";
        case ConfigurationTarget.WorkspaceFolder:
            return "workspaceFolder";
    }
    return undefined;
}

/** Upstream `IReference<ITextModel>` of `createModelReference`, on the extension host's side. */
export interface IDocumentReference {
    readonly document: vscode.TextDocument;
    dispose(): void;
}

/**
 * `registerTaskProvider` comes from outside: `tasks` is built after `workspace`
 * and waits for its folders.
 */
export function createWorkspaceNamespace(
    ctx: IVscodeHostContext,
    registerTaskProvider?: (type: string, provider: vscode.TaskProvider) => vscode.Disposable,
): typeof vscode.workspace {
    return createWorkspace(ctx, registerTaskProvider).workspace;
}

/**
 * The namespace and, kept off it, upstream's `createModelReference` for the API commands
 * (`vscode.executeCompletionItemProvider`, ...): the document is opened for the command. A content provider's document
 * that nobody had open closes when its last reference goes, as upstream disposes a model nobody holds, and the next
 * command reads the provider again: Angular's embedded templates rely on it, their provider has no `onDidChange`.
 */
export function createWorkspace(
    ctx: IVscodeHostContext,
    registerTaskProvider: (type: string, provider: vscode.TaskProvider) => vscode.Disposable = () =>
        new DisposableImpl(() => undefined),
): { workspace: typeof vscode.workspace; referenceDocument: (uri: vscode.Uri) => Promise<IDocumentReference> } {
    const { rpc, registry, documentSync, configStore } = ctx;
    registry.saver = async (uri) => (await rpc.request("workspace.save", { uri: uri.toString() })) !== null;
    const saveResource = async (params: IWireSaveParams): Promise<vscode.Uri | undefined> => {
        const saved = await rpc.request("workspace.save", params);
        return saved === null ? undefined : Uri.parse(saved.uri);
    };

    const folderSet = new ExtHostWorkspaceFolders();
    const workspaceFolders = (): readonly IExtHostWorkspaceFolder[] => folderSet.current ?? [];
    let workspaceFile: vscode.Uri | undefined;
    let userRoamingDataHome: string | undefined;

    const fsProviders = new SubprocessFileSystemProviders();

    fsProviders.onDidChangeSchemes(() => {
        rpc.notify("workspace.fileSystemProvidersChanged", {
            schemes: fsProviders.schemes(),
            readonly: fsProviders.readonly(),
        });
    });
    fsProviders.onDidChangeFile((uris) => {
        rpc.notify("workspace.fs.didChangeFile", { uris: uris.map((u) => u.toString()) });
    });

    function providedResource(method: string, raw: unknown): { uri: Uri; provider: vscode.FileSystemProvider } {
        if (typeof raw !== "string") throw new Error(`${method}: uri must be a string`);
        const uri = Uri.parse(raw);
        const provider = fsProviders.get(uri.scheme);
        if (provider === undefined) throw new Error(`no file system provider for scheme "${uri.scheme}"`);
        return { uri, provider };
    }

    rpc.handleRequest("workspace.fs.readFile", async (params): Promise<IWireReadFileResult> => {
        const p: { uri?: unknown } = params;
        const { uri, provider } = providedResource("workspace.fs.readFile", p.uri);
        const content = await provider.readFile(uri);
        return { content: Buffer.from(content).toString("base64") };
    });

    // Missing resource is `null`, not a refusal: only the error text goes over the wire, while
    // the core (writing a new file) needs exactly the `FileNotFound` code.
    rpc.handleRequest("workspace.fs.stat", async (params): Promise<IWireFileStat | null> => {
        const p: { uri?: unknown } = params;
        const { uri, provider } = providedResource("workspace.fs.stat", p.uri);
        try {
            const { type, ctime, mtime, size, permissions } = await provider.stat(uri);
            // The provider's JS may give anything here: only exactly `Readonly` travels (upstream `_asIStat`).
            const readonly = (permissions as unknown) === FilePermission.Readonly;
            return { type, ctime, mtime, size, ...(readonly ? { permissions: FilePermission.Readonly } : {}) };
        } catch (error) {
            if (error instanceof Error && (error as { code?: unknown }).code === "FileNotFound") return null;
            throw error;
        }
    });

    rpc.handleRequest("workspace.fs.writeFile", async (params): Promise<null> => {
        const p: { uri?: unknown; content?: unknown } = params;
        const { uri, provider } = providedResource("workspace.fs.writeFile", p.uri);
        if (typeof p.content !== "string") throw new Error("workspace.fs.writeFile: content must be a string");
        if (fsProviders.isWritable(uri.scheme) !== true) throw FileSystemError.NoPermissions(uri);
        await provider.writeFile(uri, new Uint8Array(Buffer.from(p.content, "base64")), {
            create: true,
            overwrite: true,
        });
        return null;
    });

    const contentProviders = new SubprocessTextDocumentContentProviders();

    contentProviders.onDidChangeSchemes(() => {
        rpc.notify("workspace.textDocumentContentProvidersChanged", { schemes: contentProviders.schemes() });
    });
    contentProviders.onDidChange((uri) => {
        rpc.notify("workspace.textDocumentContentChanged", { uri: uri.toString() });
        if (documentsWithoutModel.has(uri.toString())) void refreshDocumentWithoutModel(uri);
    });

    /**
     * Virtual documents opened by an extension but shown in no tab, so the core re-reads nothing for them.
     * Deviation: upstream closes such a model after a while, here one an extension opened lives until the tab that
     * shows it closes; one an API command opened closes with the command ({@link referenceDocument}).
     */
    const documentsWithoutModel = new Set<string>();
    /** Upstream `_documentLoader`: one load per uri in flight, a virtual document's or a model's. */
    const documentLoads = new Map<string, Promise<vscode.TextDocument>>();
    let virtualDocumentRefresh = Promise.resolve();

    /** One at a time, as upstream's `lastEvent`: a slow answer must not overwrite a newer one. */
    function refreshDocumentWithoutModel(uri: vscode.Uri): Promise<void> {
        virtualDocumentRefresh = virtualDocumentRefresh.then(async () => {
            let text: string | null = null;
            try {
                text = await contentProviders.provide(uri);
            } catch (err) {
                console.warn(`text document content provider failed for ${uri.toString()}`, err);
            }
            if (text !== null && documentsWithoutModel.has(uri.toString())) {
                documentSync.open({ uri: uri.toString(), text });
            }
        });
        return virtualDocumentRefresh;
    }

    async function languageOfDocumentWithoutModel(uri: vscode.Uri): Promise<string | undefined> {
        // Harnesses with a stub RPC answer undefined.
        const answer = (await rpc.request("languages.getLanguageOfDocument", { uri: uri.toString() })) as
            | IWireDocumentLanguage
            | undefined;
        return answer?.languageId ?? undefined;
    }

    function openVirtualDocument(uri: vscode.Uri): Promise<vscode.TextDocument> {
        const key = uri.toString();
        const loading = documentLoads.get(key);
        if (loading !== undefined) return loading;
        const opened = contentProviders
            .provide(uri)
            .then(async (text) => {
                if (text === null) throw FileSystemError.FileNotFound(uri);
                const languageId = await languageOfDocumentWithoutModel(uri);
                documentsWithoutModel.add(key);
                // Stryker disable next-line ConditionalExpression: equivalent: `applyMeta` skips an undefined language
                return documentSync.open({ uri: key, text, ...(languageId !== undefined ? { languageId } : {}) });
            })
            .finally(() => {
                documentLoads.delete(key);
            });
        documentLoads.set(key, opened);
        return opened;
    }

    /** Live references of the content providers' documents that the references opened. */
    const commandReferences = new Map<string, { count: number }>();

    async function referenceDocument(uri: vscode.Uri): Promise<IDocumentReference> {
        const key = uri.toString();
        const open = registry.get(uri);
        const owned = commandReferences.has(key) || open === undefined || open.isClosed;
        const document = await openTextDocument(uri);
        if (!owned || !documentsWithoutModel.has(key)) return { document, dispose: () => undefined };
        const references = commandReferences.get(key) ?? { count: 0 };
        commandReferences.set(key, references);
        references.count++;
        const release = toDisposable(() => {
            references.count--;
            // The extension opened it meanwhile (`openTextDocumentOfExtension`): the document is its own now.
            if (references.count > 0 || commandReferences.get(key) !== references) return;
            // Stryker disable next-line CallExpression: equivalent: frees memory; a zero entry is reused by the next reference, and an extension's open drops it
            commandReferences.delete(key);
            // A tab that showed it meanwhile owns the document now.
            if (documentsWithoutModel.delete(key)) documentSync.close(uri);
        });
        return {
            document,
            dispose: () => {
                release.dispose();
            },
        };
    }

    rpc.handleRequest(
        "workspace.provideTextDocumentContent",
        async (params, cancellation): Promise<IWireTextContentResult> => {
            const p: { uri?: unknown } = params;
            if (typeof p.uri !== "string") {
                throw new Error("workspace.provideTextDocumentContent: uri must be a string");
            }
            const uri = Uri.parse(p.uri);
            if (!contentProviders.has(uri.scheme)) {
                throw new Error(`no text document content provider for scheme "${uri.scheme}"`);
            }
            return { content: await contentProviders.provide(uri, cancellation) };
        },
    );

    // Watching is done by the core: it owns `files.watcherExclude` and the inotify budget.
    const fsWatchers = new SubprocessFileSystemWatchers({
        create: (request) => {
            rpc.notify("workspace.watcher.create", request);
        },
        dispose: (id) => {
            rpc.notify("workspace.watcher.dispose", { id });
        },
    });
    rpc.handleNotification("workspace.watcher.events", (params) => {
        const events = parseWireWatcherEvents(params);
        if (events !== null) fsWatchers.dispatch(events);
    });

    function acceptFolders(folders: readonly IWireWorkspaceFolder[] | undefined): vscode.WorkspaceFoldersChangeEvent {
        const change = folderSet.accept(folders);
        fsWatchers.setFolders(workspaceFolders().map((folder) => folder.uri.fsPath));
        return change;
    }

    const fileOperations = new ExtHostFileOperations(rpc);
    const onDidChangeConfigurationEmitter = new EventEmitter<vscode.ConfigurationChangeEvent>();
    const onDidOpenTextDocumentEmitter = documentSync.onDidOpenEmitter;
    const onDidCloseTextDocumentEmitter = documentSync.onDidCloseEmitter;
    const onDidChangeTextDocumentEmitter = documentSync.onDidChangeEmitter;
    const onWillSaveTextDocumentEmitter = new EventEmitter<vscode.TextDocumentWillSaveEvent>();
    const onDidChangeWorkspaceFoldersEmitter = new EventEmitter<vscode.WorkspaceFoldersChangeEvent>();
    const onDidSaveTextDocumentEmitter = new EventEmitter<vscode.TextDocument>();

    // Without listeners the host skips will/did-save.
    let willSaveCount = 0;
    let didSaveCount = 0;
    function pushSubscriptions(): void {
        rpc.notify("workspace.updateSubscriptions", {
            willSave: willSaveCount > 0,
            didSave: didSaveCount > 0,
        });
    }

    // A flush (whole-content replacement) arrives in didChange as a snapshot.
    rpc.handleNotification("editor.didOpen", (params) => {
        const snap = parseWireDocumentSyncSnapshot(params);
        if (snap === null) return;
        documentsWithoutModel.delete(snap.uri);
        documentSync.open(snap);
    });

    rpc.handleNotification("editor.didChange", (params) => {
        const event = parseWireDocumentChangedEvent(params);
        if (event !== null) {
            documentSync.change(event);
            return;
        }
        const snap = parseWireDocumentSyncSnapshot(params);
        if (snap !== null) documentSync.open(snap);
    });

    rpc.handleNotification("editor.didChangeDocumentState", (params) => {
        const p: { uri?: unknown; version?: unknown; isDirty?: unknown; eol?: unknown; encoding?: unknown } = params;
        if (typeof p.uri !== "string" || typeof p.isDirty !== "boolean" || typeof p.version !== "number") return;
        if (p.eol !== 1 && p.eol !== 2) return;
        documentSync.changeState({
            uri: p.uri,
            version: p.version,
            isDirty: p.isDirty,
            eol: p.eol,
            ...(typeof p.encoding === "string" ? { encoding: p.encoding } : {}),
        });
    });

    rpc.handleNotification("editor.didClose", (params) => {
        const p: { uri?: unknown } = params;
        if (typeof p.uri !== "string" || p.uri === "") return;
        documentsWithoutModel.delete(p.uri);
        documentSync.close(Uri.parse(p.uri));
    });

    rpc.handleNotification("workspace.initialize", (params) => {
        const p: {
            configuration?: unknown;
            settingIds?: unknown;
            workspaceFolders?: readonly IWireWorkspaceFolder[];
            workspaceFile?: unknown;
            userRoamingDataHome?: unknown;
        } = params;
        configStore.setData(p.configuration, p.settingIds);
        workspaceFile = typeof p.workspaceFile === "string" ? Uri.parse(p.workspaceFile) : undefined;
        userRoamingDataHome = typeof p.userRoamingDataHome === "string" ? p.userRoamingDataHome : undefined;
        const folders = p.workspaceFolders ?? [];
        // As upstream: a workspace file without folders is still a workspace.
        acceptFolders(folders.length === 0 && workspaceFile === undefined ? undefined : folders);
    });

    const fireConfigurationChange = (
        affectedKeys: readonly string[] | undefined,
        valueChanged: ReturnType<WorkspaceConfigStore["setData"]>,
    ): void => {
        onDidChangeConfigurationEmitter.fire({
            affectsConfiguration: (section: string, scope?: vscode.ConfigurationScope): boolean => {
                if (affectedKeys?.some((key) => key === section || key.startsWith(section + ".")) !== true)
                    return false;
                const overrides = scopeToOverrides(scope);
                return overrides === undefined || valueChanged(section, overrides);
            },
        });
    };

    // Upstream `$acceptWorkspaceData`: a rename or a reorder fires too, with nothing in the event.
    rpc.handleNotification("workspace.foldersChanged", (params) => {
        const valueChanged = configStore.setData(params.configuration, params.settingIds);
        const folders = Object.freeze(acceptFolders(params.workspaceFolders));
        if (params.affectedKeys !== undefined) fireConfigurationChange(params.affectedKeys, valueChanged);
        onDidChangeWorkspaceFoldersEmitter.fire(folders);
    });

    rpc.handleNotification("workspace.configurationChanged", (params) => {
        const p: { configuration?: unknown; settingIds?: unknown; affectedKeys?: readonly string[] } = params;
        const valueChanged = configStore.setData(p.configuration, p.settingIds);
        fireConfigurationChange(p.affectedKeys, valueChanged);
    });

    // The request carries no text: the document comes from the mirror; stale or not open — no edits.
    rpc.handleRequest("workspace.willSaveTextDocument", async (params): Promise<WireTextEdit[]> => {
        const p: IWireWillSaveParams = params;
        const doc = documentSync.resolve(p.uri, p.version, p.languageId);
        if (doc === null) return [];
        doc.applyMeta({
            uri: p.uri,
            isDirty: p.isDirty,
            ...(p.eol === 1 || p.eol === 2 ? { eol: p.eol } : {}),
            ...(typeof p.encoding === "string" ? { encoding: p.encoding } : {}),
        });
        const thenables: Thenable<readonly vscode.TextEdit[]>[] = [];
        let collecting = true;
        const event: vscode.TextDocumentWillSaveEvent = {
            document: doc,
            reason: p.reason ?? TextDocumentSaveReason.Manual,
            waitUntil: (thenable: Thenable<unknown>): void => {
                // waitUntil is valid only during event dispatch (as in VS Code).
                if (collecting) thenables.push(Promise.resolve(thenable) as Thenable<readonly vscode.TextEdit[]>);
            },
        };
        onWillSaveTextDocumentEmitter.fire(event);
        collecting = false;

        const settled = await Promise.all(
            thenables.map((thenable) =>
                Promise.race([
                    Promise.resolve(thenable).catch(() => [] as readonly vscode.TextEdit[]),
                    listenerTimeout(),
                ]),
            ),
        );
        const edits: WireTextEdit[] = [];
        for (const result of settled) {
            if (!Array.isArray(result)) continue;
            for (const edit of result) {
                const wire = edit instanceof TextEdit ? serializeWillSaveTextEdit(edit) : null;
                if (wire !== null) edits.push(wire);
            }
        }
        return edits;
    });

    rpc.handleNotification("workspace.didSaveTextDocument", (params) => {
        const p: { uri?: unknown; languageId?: unknown } = params;
        if (typeof p.uri !== "string") return;
        const doc = registry.upsertMeta({
            uri: p.uri,
            ...(typeof p.languageId === "string" ? { languageId: p.languageId } : {}),
        });
        onDidSaveTextDocumentEmitter.fire(doc);
    });

    function getConfiguration(section?: string, scope?: unknown): vscode.WorkspaceConfiguration {
        const prefix = section !== undefined && section !== "" ? section + "." : "";
        const overrides = scopeToOverrides(scope);
        // `T` of get/inspect is the caller's assertion (as upstream); there is nothing to check it against.
        const config: vscode.WorkspaceConfiguration & Record<string, unknown> = {
            get: <T>(key: string, defaultValue?: T): T | undefined => {
                // `null` is a value: the default answers only for a missing key.
                const configured = configStore.get(prefix + key, overrides);
                return (configured === undefined ? defaultValue : configured) as T | undefined;
            },
            has: (key: string): boolean => configStore.get(prefix + key, overrides) !== undefined,
            inspect: <T>(key: string) => {
                const r = configStore.inspect(prefix + key, overrides);
                return {
                    key: r.key,
                    defaultValue: r.defaultValue as T | undefined,
                    globalValue: r.globalValue as T | undefined,
                    workspaceValue: r.workspaceValue as T | undefined,
                    workspaceFolderValue: r.workspaceFolderValue as T | undefined,
                };
            },
            update: (key: string, value: unknown, target?: unknown, overrideInLanguage?: boolean) =>
                updateConfiguration(prefix + key, value, target, overrideInLanguage, overrides),
        };
        // VS Code exposes the section values as fields of the configuration object.
        for (const [key, value] of Object.entries(configStore.section(section, overrides))) {
            if (key in config) continue; // do not overwrite get/has/inspect/update
            config[key] = value;
        }
        // As upstream: assigning a field (`config.tabSize = 4`) throws in strict code instead of pretending to write.
        return Object.freeze(config);
    }

    /**
     * By the time it resolves, the new value has already arrived via `configurationChanged`: the host
     * sends it over the same channel before the response. Refusal is a rejected promise without a toast.
     */
    async function updateConfiguration(
        key: string,
        value: unknown,
        targetArg: unknown,
        overrideInLanguage: boolean | undefined,
        overrides: IConfigurationOverrides | undefined,
    ): Promise<void> {
        const target = parseConfigurationTarget(targetArg);
        const resource = overrides?.resource?.toString();
        const languageId = overrides?.overrideIdentifier;
        await rpc.request("configuration.update", {
            key,
            ...(value !== undefined ? { value } : {}),
            ...(target !== undefined ? { target } : {}),
            ...(resource !== undefined ? { resource } : {}),
            ...(languageId !== undefined ? { languageId } : {}),
            // Extensions in plain JS pass `null` for "not given" too.
            ...(typeof overrideInLanguage === "boolean" ? { overrideInLanguage } : {}),
        });
    }

    /** Upstream `getRelativePath`: the folder's name goes first by default when there are several folders. */
    function asRelativePath(
        pathOrUri: string | vscode.Uri,
        includeWorkspaceFolder = workspaceFolders().length > 1,
    ): string {
        const resource = typeof pathOrUri === "string" ? Uri.file(pathOrUri) : pathOrUri;
        // By the directory: a folder itself is relative to the folder around it.
        const folder = findWorkspaceFolder(workspaceFolders(), UriUtils.dirname(resource));
        if (folder === undefined) return typeof pathOrUri === "string" ? pathOrUri : pathOrUri.fsPath;
        const relativePath = nodePath.relative(folder.uri.fsPath, resource.fsPath).split(nodePath.sep).join("/");
        // The folder `/` has no name.
        return includeWorkspaceFolder && folder.name !== "" ? `${folder.name}/${relativePath}` : relativePath;
    }

    /** As upstream, the extension's own `$tryOpenDocument` holds the document: a command's reference no longer closes it. */
    async function openTextDocumentOfExtension(
        uriOrPathOrOptions?: vscode.Uri | string | IUntitledDocumentOptions,
        options?: { encoding?: string },
    ): Promise<vscode.TextDocument> {
        const document = await openTextDocument(uriOrPathOrOptions, options);
        commandReferences.delete(document.uri.toString());
        return document;
    }

    async function openTextDocument(
        uriOrPathOrOptions?: vscode.Uri | string | IUntitledDocumentOptions,
        options?: { encoding?: string },
    ): Promise<vscode.TextDocument> {
        // Cast: an extension's `vscode.Uri` is always our `Uri`; the check filtered the rest.
        if (typeof uriOrPathOrOptions !== "string" && !(uriOrPathOrOptions instanceof Uri)) {
            return createUntitledDocument((uriOrPathOrOptions ?? {}) as IUntitledDocumentOptions);
        }
        const uriOrPath = uriOrPathOrOptions;
        // A string is a disk path (the `openTextDocument(path)` overload), not a uri.
        const uri = typeof uriOrPath === "string" ? Uri.file(uriOrPath) : uriOrPath;
        const open = registry.get(uri);
        const requestedEncoding = options?.encoding;
        // A closed document stays in the registry for the references extensions keep; it is not open.
        if (open !== undefined && !open.isClosed) {
            // Upstream `ensureDocumentData`: another encoding goes to the main side.
            if (requestedEncoding === undefined || open.encoding === requestedEncoding) return open;
        } else if (uri.scheme === "untitled" || uri.scheme === "file" || fsProviders.get(uri.scheme) !== undefined) {
            // As upstream's document map: what opens now is a new document, a held closed one stays closed.
            registry.forget(uri);
        }

        if (uri.scheme === "untitled") return loadDocument(uri, requestedEncoding);

        // Upstream: a file system provider wins over a content provider of the same scheme, and its resource is a
        // live document the main side holds, as a file's. The encoding is the BOM's, otherwise utf-8 (out of scope).
        if (fsProviders.get(uri.scheme) !== undefined) return loadDocument(uri, undefined);

        if (contentProviders.has(uri.scheme)) return openVirtualDocument(uri);

        if (uri.scheme !== "file") return openAfterActivation(uri);

        return loadDocument(uri, requestedEncoding);
    }

    /**
     * Upstream `TextModelResolverService`: a scheme with neither provider is asked of the main side, which activates
     * `onFileSystem:<scheme>` and waits for it; then the resource is resolved once more. The provider's registration
     * arrives before the answer.
     */
    async function openAfterActivation(uri: Uri): Promise<vscode.TextDocument> {
        const opened = await rpc.request("workspace.openTextDocument", { uri: uri.toString() });
        // The main side already holds the provider's resource: `editor.didOpen` came before the answer.
        const live = opened ? registry.get(Uri.parse(opened.uri)) : undefined;
        if (live !== undefined && !live.isClosed) return live;
        // Above the sync limit there is no live document: the usual load reads it through the provider.
        if (fsProviders.get(uri.scheme) !== undefined) return loadDocument(uri, undefined);
        if (contentProviders.has(uri.scheme)) return openVirtualDocument(uri);
        // For non-file schemes `fsPath` is not a path; do not pass it to node:fs.
        throw FileSystemError.Unavailable(uri);
    }

    /**
     * A request that finds a load in flight is asked again after it: the open document answers it, or a reread when
     * it asked for another encoding (upstream `ensureDocumentData`).
     */
    function loadDocument(uri: Uri, encoding: string | undefined): Promise<vscode.TextDocument> {
        const key = uri.toString();
        const pending = documentLoads.get(key);
        if (pending !== undefined) return pending.then(() => openTextDocument(uri, { encoding }));
        const load = requestDocument(uri, encoding).finally(() => documentLoads.delete(key));
        documentLoads.set(key, load);
        return load;
    }

    /**
     * The live model: edits reach this very object, a save writes the file. `editor.didOpen` (and the state after
     * a reread in another encoding) arrives before the response.
     */
    async function requestDocument(uri: Uri, encoding: string | undefined): Promise<vscode.TextDocument> {
        const withEncoding = encoding === undefined ? {} : { encoding };
        if (uri.scheme === "untitled") {
            const { uri: opened } = await rpc.request("workspace.createUntitledDocument", {
                uri: uri.toString(),
                ...withEncoding,
            });
            return registry.get(Uri.parse(opened)) ?? makeEphemeralDocument(uri, "", "utf8");
        }
        // The main side answers the canonical uri (upstream `ensureDocumentData`): `/a//b` is the document `/a/b`.
        const opened = await rpc.request("workspace.openTextDocument", { uri: uri.toString(), ...withEncoding });
        const live = registry.get(opened ? Uri.parse(opened.uri) : uri);
        if (live !== undefined && !live.isClosed) return live;

        // No live document: not a readable resource (the read reports why) or above the sync limit.
        const fsProvider = fsProviders.get(uri.scheme);
        const bytes =
            fsProvider === undefined
                ? await ctx.disk.readFile(uri.fsPath)
                : Buffer.from(await fsProvider.readFile(uri));
        return ephemeralDocumentOfBytes(uri, bytes, encoding);
    }

    async function ephemeralDocumentOfBytes(
        uri: Uri,
        bytes: Buffer,
        encoding: string | undefined,
    ): Promise<ExtHostTextDocument> {
        const { text, encoding: read } = await decodeBuffer(bytes, encoding);
        return makeEphemeralDocument(uri, text, read, await languageOfDocumentWithoutModel(uri));
    }

    /**
     * `editor.didOpen` arrives before the response, so the document is already in the registry.
     * It is missing only beyond the sync threshold — then it is returned as ephemeral.
     */
    async function createUntitledDocument({
        content,
        language,
        encoding,
    }: IUntitledDocumentOptions): Promise<vscode.TextDocument> {
        // Options come from extension JS; the type is no guarantee.
        const text = typeof content === "string" ? content : undefined;
        const { uri: created } = await rpc.request("workspace.createUntitledDocument", {
            ...(text !== undefined ? { content: text } : {}),
            ...(typeof language === "string" ? { language } : {}),
            ...(typeof encoding === "string" ? { encoding } : {}),
        });
        const uri = Uri.parse(created);
        return registry.get(uri) ?? makeEphemeralDocument(uri, text ?? "", "utf8");
    }

    /** Outside the registry: this is not an open buffer. */
    function makeEphemeralDocument(uri: Uri, text: string, encoding: string, languageId?: string): ExtHostTextDocument {
        const doc = new ExtHostTextDocument(uri, registry.wordDefinitionFor, registry.saveDocument);
        doc.applyFull({
            uri: uri.toString(),
            text,
            encoding,
            // Stryker disable next-line ConditionalExpression: equivalent: `applyMeta` skips an undefined language
            ...(languageId !== undefined ? { languageId } : {}),
            eol: detectEndOfLine(text) === CoreEndOfLine.CRLF ? EndOfLine.CRLF : EndOfLine.LF,
        });
        return doc;
    }

    /**
     * Upstream computes it on the main side (`$resolveDecoding`, `$resolveEncoding`); here the raw layers are
     * local, so no round trip but the language of the resource.
     */
    async function encodingContext(uri: vscode.Uri | undefined): Promise<IEncodingContext> {
        const languageId = uri === undefined ? undefined : await languageOfDocumentWithoutModel(uri);
        return {
            resource: uri,
            utf8Directories: defaultUtf8Directories(
                userRoamingDataHome,
                workspaceFolders()
                    .filter((folder) => folder.uri.scheme === "file")
                    .map((folder) => folder.uri.fsPath),
            ),
            setting: (key) => configStore.get(key, { resource: uri, overrideIdentifier: languageId }),
        };
    }

    /** Upstream `toEncodeDecodeParameters`: anything else in the options is ignored. */
    function encodingParameters(options: unknown): { uri: vscode.Uri | undefined; encoding: string | undefined } {
        const { uri, encoding } = (typeof options === "object" && options !== null ? options : {}) as {
            uri?: unknown;
            encoding?: unknown;
        };
        return {
            uri: uri instanceof Uri ? uri : undefined,
            encoding: typeof encoding === "string" && encoding !== "" ? encoding : undefined,
        };
    }

    async function decode(content: Uint8Array, options?: { uri?: vscode.Uri; encoding?: string }): Promise<string> {
        const { uri, encoding } = encodingParameters(options);
        const buffer = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
        return decodeForResource(buffer, await encodingContext(uri), encoding);
    }

    /** A Node `Buffer`, as upstream's `VSBuffer.buffer`: extensions call `.toString()` on it. */
    async function encode(content: string, options?: { uri?: vscode.Uri; encoding?: string }): Promise<Uint8Array> {
        const { uri, encoding } = encodingParameters(options);
        return encodeForResource(content, await encodingContext(uri), encoding);
    }

    const workspaceNs = {
        registerTaskProvider,
        /** Upstream `getPath`: legacy from before multi-root, the first folder. */
        get rootPath(): string | undefined {
            return workspaceFolders().at(0)?.uri.fsPath;
        },
        set rootPath(_value: string | undefined) {
            throw new TypeError("rootPath is read-only");
        },

        get workspaceFolders(): readonly vscode.WorkspaceFolder[] | undefined {
            return folderSet.current;
        },

        get name(): string | undefined {
            // Upstream `getWorkspaceLabel`: `web.code-workspace` → `web (Workspace)`.
            if (workspaceFile?.scheme === "untitled") return UNTITLED_WORKSPACE_LABEL;
            if (workspaceFile !== undefined) return `${workspaceFileLabel(workspaceFile.fsPath)} (Workspace)`;
            return workspaceFolders().at(0)?.name;
        },

        get workspaceFile(): vscode.Uri | undefined {
            return workspaceFile;
        },

        // A closed document stays in the registry for the references extensions keep; it is not open.
        get textDocuments(): readonly vscode.TextDocument[] {
            return registry.all().filter((document) => !document.isClosed);
        },

        fs: createFileSystemNamespace(ctx.disk.fs, fsProviders, async (scheme) => {
            await rpc.request("workspace.fs.activateProvider", { scheme });
        }),

        registerFileSystemProvider: (
            scheme: string,
            provider: vscode.FileSystemProvider,
            options?: { readonly isCaseSensitive?: boolean; readonly isReadonly?: boolean | vscode.MarkdownString },
        ): vscode.Disposable => {
            const registration = fsProviders.register(scheme, provider, options);
            return new DisposableImpl(() => {
                registration.dispose();
            });
        },

        getConfiguration,
        asRelativePath,
        // Cast to the three d.ts overloads: the implementation tells the shape apart at runtime.
        openTextDocument: openTextDocumentOfExtension as unknown as typeof vscode.workspace.openTextDocument,
        decode,
        encode,

        onDidChangeConfiguration: onDidChangeConfigurationEmitter.event,
        onDidOpenTextDocument: onDidOpenTextDocumentEmitter.event,
        onDidChangeTextDocument: onDidChangeTextDocumentEmitter.event,
        onDidCloseTextDocument: onDidCloseTextDocumentEmitter.event,

        // As upstream, only for changes in place of a `.code-workspace` window that keep the first folder: any other
        // change restarts the subprocess, and the new process reads the new `workspaceFolders` in `activate()`.
        onDidChangeWorkspaceFolders: onDidChangeWorkspaceFoldersEmitter.event,
        updateWorkspaceFolders: (
            start: number,
            deleteCount: number | undefined | null,
            ...workspaceFoldersToAdd: { readonly uri: vscode.Uri; readonly name?: string }[]
        ): boolean => {
            const update = folderSet.update(start, deleteCount ?? 0, workspaceFoldersToAdd);
            if (update === undefined) return false;
            rpc.request("workspace.updateWorkspaceFolders", {
                extensionId: ctx.owner.current ?? null,
                index: start,
                deleteCount: deleteCount ?? 0,
                foldersToAdd: update.foldersToAdd,
            }).then(update.settle, update.settle);
            return true;
        },
        onDidCreateFiles: fileOperations.onDidCreateFiles,
        onDidDeleteFiles: fileOperations.onDidDeleteFiles,
        onDidRenameFiles: fileOperations.onDidRenameFiles,
        onWillCreateFiles: fileOperations.onWillCreateFiles,
        onWillDeleteFiles: fileOperations.onWillDeleteFiles,
        onWillRenameFiles: fileOperations.onWillRenameFiles,
        onDidOpenNotebookDocument: naiveEvent(),
        onDidCloseNotebookDocument: naiveEvent(),
        onDidChangeNotebookDocument: naiveEvent(),
        onDidSaveNotebookDocument: naiveEvent(),
        notebookDocuments: [] as readonly unknown[],
        applyEdit: (edit: vscode.WorkspaceEdit, metadata?: vscode.WorkspaceEditMetadata): Thenable<boolean> => {
            if (!(edit instanceof WorkspaceEdit)) return Promise.resolve(false);
            const ops = serializeWorkspaceEdit(edit);
            // All-or-nothing, as in VS Code: applying "halfway" is not allowed.
            if (ops === null) return Promise.resolve(false);
            // An empty edit is a vacuous success, as in VS Code.
            if (ops.length === 0) return Promise.resolve(true);
            const params: IWireApplyWorkspaceEditParams = {
                ops,
                ...(metadata?.isRefactoring === true ? { isRefactoring: true } : {}),
            };
            return rpc.request("workspace.applyEdit", params);
        },
        save: (uri: vscode.Uri): Promise<vscode.Uri | undefined> => saveResource({ uri: uri.toString() }),
        saveAs: (uri: vscode.Uri): Promise<vscode.Uri | undefined> =>
            saveResource({ uri: uri.toString(), saveAs: true }),
        saveAll: (includeUntitled?: boolean): Thenable<boolean> =>
            rpc.request("workspace.saveAll", includeUntitled === true ? { includeUntitled: true } : {}),
        // No fallback to `workspaceFolders[0]`: a file outside the folders gets `undefined`, as upstream.
        getWorkspaceFolder: (uri: vscode.Uri): vscode.WorkspaceFolder | undefined =>
            findWorkspaceFolder(workspaceFolders(), uri),
        createFileSystemWatcher: (
            globPattern: vscode.GlobPattern,
            ignoreCreateEvents = false,
            ignoreChangeEvents = false,
            ignoreDeleteEvents = false,
        ): vscode.FileSystemWatcher => {
            const flags = { ignoreCreateEvents, ignoreChangeEvents, ignoreDeleteEvents };
            if (typeof globPattern === "string") return fsWatchers.createInFolders(globPattern, flags);
            const provided = providerWatchTarget(globPattern, (scheme) => fsProviders.get(scheme));
            if (provided !== null) {
                // As upstream: a watcher that ignores every kind of event does not ask the provider to watch.
                if (ignoreCreateEvents && ignoreChangeEvents && ignoreDeleteEvents)
                    return fsWatchers.createInert(flags);
                return watchProviderFiles(
                    provided,
                    flags,
                    watcherExcludeGlobs(excludeReaderFor(configStore, provided.base)),
                );
            }
            const resolved = resolveGlobPattern(globPattern);
            // A scheme without a provider or a garbage pattern gives a silent watcher: the extension does not have to
            // check for this.
            return resolved === null ? fsWatchers.createInert(flags) : fsWatchers.create(resolved, flags);
        },
        /**
         * In the subprocess, without RPC: upstream asks the core, which runs rg in the extension host as well
         * (`ExtHostSearch`).
         */
        findFiles: async (
            include: vscode.GlobPattern,
            exclude?: vscode.GlobPattern | null,
            maxResults?: number,
            token?: vscode.CancellationToken,
        ): Promise<vscode.Uri[]> => {
            // By path: nested folders find the same file.
            const results = new Map<string, Uri>();
            const limit = maxResults ?? Number.POSITIVE_INFINITY;
            // Cancellation and a zero limit are not handled separately: the search returns an empty list for them.
            for (const resolved of findFilesBases(include, workspaceFolders())) {
                const relativePaths = await ctx.disk.findFiles(
                    {
                        base: resolved.base,
                        include: resolved.pattern,
                        excludes: findFilesExcludes(exclude, resolved.base, configStore),
                        // Not the remainder: some of these may be found already.
                        maxResults: limit,
                        followSymlinks: readFollowSymlinks(excludeReaderFor(configStore, Uri.file(resolved.base))),
                    },
                    token ?? CancellationTokenNone,
                );
                for (const relativePath of relativePaths) {
                    const absolutePath = nodePath.join(resolved.base, relativePath);
                    results.set(absolutePath, Uri.file(absolutePath));
                    // `maxResults` applies to the whole result, not per folder.
                    if (results.size >= limit) return [...results.values()];
                }
            }
            return [...results.values()];
        },

        registerTextDocumentContentProvider: (
            scheme: string,
            provider: vscode.TextDocumentContentProvider,
        ): vscode.Disposable => {
            const registration = contentProviders.register(scheme, provider);
            return new DisposableImpl(() => {
                registration.dispose();
            });
        },

        // No trust model — like VS Code with workspace trust disabled. `false`
        // would push Ruff into the forced bundled path with a warning in the log.
        isTrusted: true,
        onDidGrantWorkspaceTrust: naiveVoidEvent(),
        // Proposed `workspaceTrust`, not declared: js-debug asks before attaching to every process of its JavaScript
        // Debug Terminal, and without the member the terminal's `node app.js` hung unattached.
        requestWorkspaceTrust: (): Promise<boolean> => Promise.resolve(true),
        // Proposed `portsAttributes`, not declared: Diode forwards no ports, so the provider is never asked. debugpy
        // registers one in `activate()`, and without the member its activation threw.
        registerPortAttributesProvider: (): vscode.Disposable => new DisposableImpl(() => undefined),

        onWillSaveTextDocument: (
            listener: (e: vscode.TextDocumentWillSaveEvent) => unknown,
            thisArgs?: unknown,
            disposables?: vscode.Disposable[],
        ): vscode.Disposable => {
            // `disposables` go to the wrapper, not the inner subscription: otherwise dispose would not decrement the counter.
            const inner = onWillSaveTextDocumentEmitter.event(listener as never, thisArgs);
            willSaveCount++;
            if (willSaveCount === 1) pushSubscriptions();
            const wrapper = new DisposableImpl(() => {
                inner.dispose();
                willSaveCount--;
                if (willSaveCount === 0) pushSubscriptions();
            });
            if (disposables !== undefined) disposables.push(wrapper);
            return wrapper;
        },

        onDidSaveTextDocument: (
            listener: (e: vscode.TextDocument) => unknown,
            thisArgs?: unknown,
            disposables?: vscode.Disposable[],
        ): vscode.Disposable => {
            const inner = onDidSaveTextDocumentEmitter.event(listener as never, thisArgs);
            didSaveCount++;
            if (didSaveCount === 1) pushSubscriptions();
            const wrapper = new DisposableImpl(() => {
                inner.dispose();
                didSaveCount--;
                if (didSaveCount === 0) pushSubscriptions();
            });
            if (disposables !== undefined) disposables.push(wrapper);
            return wrapper;
        },
    };

    return { workspace: implementsApi<typeof vscode.workspace>()(workspaceNs), referenceDocument };
}
