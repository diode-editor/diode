import type * as vscode from "vscode";

import { matchRelativeGlob } from "../../../base/common/glob.ts";
import { DisposableStore } from "../../../base/common/lifecycle.ts";
import { Uri } from "../../../base/common/uri.ts";

import { EventEmitter, FileChangeType, RelativePattern } from "./vscodeTypes.ts";
import { isRecursiveWatchPattern } from "./watchPattern.ts";
import type { IWireWatcherCreate, IWireWatcherEvents } from "./wireTypes.ts";

export interface IWatcherTransport {
    create(request: IWireWatcherCreate): void;
    dispose(id: number): void;
}

export interface IResolvedGlobPattern {
    readonly base: string;
    readonly pattern: string;
}

/** A pattern with its own base; `null` for one without a place on disk, a string among them. */
export function resolveGlobPattern(
    // `unknown`, not `vscode.GlobPattern`: a foreign object from another extension runtime
    // routinely arrives here, so the checks below are not decorative.
    globPattern: unknown,
): IResolvedGlobPattern | null {
    if (typeof globPattern !== "object" || globPattern === null) return null;
    const raw = globPattern as { baseUri?: unknown; base?: unknown; pattern?: unknown };
    if (typeof raw.pattern !== "string") return null;
    const base = baseFsPath(globPattern instanceof RelativePattern ? globPattern.baseUri : raw.baseUri, raw.base);
    return base === null ? null : { base, pattern: raw.pattern };
}

/**
 * A string `base` is the legacy form of `RelativePattern`. A `Uri` of another scheme is no place on disk
 * (`vscode://schemas-associations/` would be `/schemas-associations`): upstream reaches it only through that scheme's
 * provider (`providerWatchTarget`), without one there is nothing to resolve.
 */
function baseFsPath(baseUri: unknown, base: unknown): string | null {
    if (baseUri instanceof Uri) return baseUri.scheme === "file" ? baseUri.fsPath : null;
    if (typeof baseUri === "object" && baseUri !== null) {
        const fsPath = (baseUri as { fsPath?: unknown }).fsPath;
        if (typeof fsPath === "string" && fsPath !== "") return fsPath;
    }
    return typeof base === "string" && base !== "" ? base : null;
}

export interface IProviderWatchTarget {
    readonly provider: vscode.FileSystemProvider;
    readonly base: Uri;
    readonly pattern: string;
}

/** A pattern whose base is not on disk: a `RelativePattern` on a `Uri` of another scheme that has a provider. */
export function providerWatchTarget(
    globPattern: unknown,
    providerOf: (scheme: string) => vscode.FileSystemProvider | undefined,
): IProviderWatchTarget | null {
    // `Object()`: a string pattern or garbage has no `baseUri` and falls through to `null` below.
    const { baseUri, pattern } = Object(globPattern) as { baseUri?: unknown; pattern?: unknown };
    if (!(baseUri instanceof Uri) || baseUri.scheme === "file" || typeof pattern !== "string") return null;
    const provider = providerOf(baseUri.scheme);
    return provider === undefined ? null : { provider, base: baseUri, pattern };
}

export interface IWatcherIgnoreFlags {
    readonly ignoreCreateEvents: boolean;
    readonly ignoreChangeEvents: boolean;
    readonly ignoreDeleteEvents: boolean;
}

/**
 * Upstream routes such a watcher through the main thread's file service back to the provider; here the
 * provider lives in the same subprocess, so the hop is skipped. As upstream (`extHostFileSystemEventService.ts`):
 * `provider.watch` is recursive by {@link isRecursiveWatchPattern}, a recursive watch gets `files.watcherExclude`
 * as `excludes`, and `onDidChangeFile` events reach the watcher only when they match the pattern under the base.
 */
export function watchProviderFiles(
    target: IProviderWatchTarget,
    flags: IWatcherIgnoreFlags,
    watcherExcludes: readonly string[],
): vscode.FileSystemWatcher {
    const { provider } = target;
    const store = new DisposableStore();
    const onDidCreate = store.add(new EventEmitter<vscode.Uri>());
    const onDidChange = store.add(new EventEmitter<vscode.Uri>());
    const onDidDelete = store.add(new EventEmitter<vscode.Uri>());
    const byType = new Map<vscode.FileChangeType, EventEmitter<vscode.Uri>>();
    if (!flags.ignoreCreateEvents) byType.set(FileChangeType.Created, onDidCreate);
    if (!flags.ignoreChangeEvents) byType.set(FileChangeType.Changed, onDidChange);
    if (!flags.ignoreDeleteEvents) byType.set(FileChangeType.Deleted, onDidDelete);
    const relativePattern = { base: target.base.path, pattern: target.pattern };
    store.add(
        provider.onDidChangeFile((events) => {
            for (const { type, uri } of events) {
                if (matchRelativeGlob(relativePattern, uri.path)) byType.get(type)?.fire(uri);
            }
        }),
    );
    const recursive = isRecursiveWatchPattern(target.pattern);
    // Never synchronously: upstream's `watch` arrives after an RPC round trip, and callers (upstream's own
    // `workspace-watcher` test) subscribe to the provider's side only after `createFileSystemWatcher` returns.
    queueMicrotask(() => {
        if (store.isDisposed) return;
        try {
            store.add(provider.watch(target.base, { recursive, excludes: recursive ? watcherExcludes : [] }));
        } catch {
            // The provider may belong to another extension: its failure must not throw into the caller,
            // upstream only logs it on the main side. The watcher stays valid and hears `onDidChangeFile`.
        }
    });
    return {
        ...flags,
        onDidCreate: onDidCreate.event,
        onDidChange: onDidChange.event,
        onDidDelete: onDidDelete.event,
        dispose: () => {
            store.dispose();
        },
    };
}

interface IExtensionWatcher {
    readonly pattern: string;
    readonly flags: IWatcherIgnoreFlags;
    readonly onDidCreate: EventEmitter<vscode.Uri>;
    readonly onDidChange: EventEmitter<vscode.Uri>;
    readonly onDidDelete: EventEmitter<vscode.Uri>;
    /** The host's watchers behind it, id by base: one of a `RelativePattern`, one per folder of a string pattern. */
    readonly hostIds: Map<string, number>;
}

/** The core does the watching: the subprocess must not hand out the inotify budget or know `files.watcherExclude`. */
export class SubprocessFileSystemWatchers {
    private readonly byHostId = new Map<number, { readonly watcher: IExtensionWatcher; readonly base: string }>();
    private readonly inFolders = new Set<IExtensionWatcher>();
    private folders: readonly string[] = [];
    private nextId = 1;

    public constructor(private readonly transport: IWatcherTransport) {}

    /** `ignore*Events` flags go to the host: an unneeded event must not cross the process boundary. */
    public create(resolved: IResolvedGlobPattern, flags: IWatcherIgnoreFlags): vscode.FileSystemWatcher {
        return this.open(resolved.pattern, [resolved.base], flags).handle;
    }

    /**
     * A string pattern: every workspace folder, also one added later ({@link setFolders}). A pattern is relative to its
     * folder, and a file of nested folders is reported once.
     */
    public createInFolders(pattern: string, flags: IWatcherIgnoreFlags): vscode.FileSystemWatcher {
        const { watcher, handle } = this.open(pattern, this.folders, flags);
        this.inFolders.add(watcher);
        return handle;
    }

    /** The workspace folders have changed; a folder that stays keeps its watcher on the host. */
    public setFolders(folders: readonly string[]): void {
        this.folders = folders;
        for (const watcher of this.inFolders) this.watchBases(watcher, folders);
    }

    private open(
        pattern: string,
        bases: readonly string[],
        flags: IWatcherIgnoreFlags,
    ): { watcher: IExtensionWatcher; handle: vscode.FileSystemWatcher } {
        const watcher: IExtensionWatcher = {
            pattern,
            flags,
            onDidCreate: new EventEmitter<vscode.Uri>(),
            onDidChange: new EventEmitter<vscode.Uri>(),
            onDidDelete: new EventEmitter<vscode.Uri>(),
            hostIds: new Map(),
        };
        this.watchBases(watcher, bases);
        const handle = {
            ...flags,
            onDidCreate: watcher.onDidCreate.event,
            onDidChange: watcher.onDidChange.event,
            onDidDelete: watcher.onDidDelete.event,
            dispose: () => {
                this.inFolders.delete(watcher);
                this.watchBases(watcher, []);
                watcher.onDidCreate.dispose();
                watcher.onDidChange.dispose();
                watcher.onDidDelete.dispose();
            },
        };
        return { watcher, handle };
    }

    private watchBases(watcher: IExtensionWatcher, bases: readonly string[]): void {
        const { hostIds, pattern, flags } = watcher;
        for (const [base, id] of hostIds) {
            if (bases.includes(base)) continue;
            hostIds.delete(base);
            this.byHostId.delete(id);
            this.transport.dispose(id);
        }
        for (const base of bases) {
            if (hostIds.has(base)) continue;
            const id = this.nextId++;
            hostIds.set(base, id);
            this.byHostId.set(id, { watcher, base });
            this.transport.create({ id, base, pattern, ...flags });
        }
    }

    /** Valid but silent. */
    public createInert(flags: IWatcherIgnoreFlags): vscode.FileSystemWatcher {
        // Stryker disable next-line StringLiteral: equivalent: without a base the pattern is neither sent nor matched
        return this.open("", [], flags).handle;
    }

    public dispatch(events: IWireWatcherEvents): void {
        const source = this.byHostId.get(events.id);
        // Race on close: the host managed to send a batch before `workspace.watcher.dispose`.
        if (source === undefined) return;
        const { watcher, base } = source;
        for (const event of events.events) {
            const uri = Uri.parse(event.uri);
            if (isReportedByNestedBase(watcher, base, uri)) continue;
            if (event.type === "created") watcher.onDidCreate.fire(uri);
            else if (event.type === "changed") watcher.onDidChange.fire(uri);
            else watcher.onDidDelete.fire(uri);
        }
    }
}

/**
 * Nested folders are watched each on its own, so the host reports one file from all of them; the deepest one whose
 * pattern matches has the word, as its `files.watcherExclude` is the one of the file.
 */
function isReportedByNestedBase({ hostIds, pattern }: IExtensionWatcher, base: string, uri: Uri): boolean {
    // Every base that matches contains the file, so a longer one is deeper.
    return [...hostIds.keys()].some(
        (other) => other.length > base.length && matchRelativeGlob({ base: Uri.file(other).path, pattern }, uri.path),
    );
}
