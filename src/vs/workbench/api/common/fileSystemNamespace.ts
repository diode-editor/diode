import type * as vscode from "vscode";

import { Emitter } from "../../../base/common/event.ts";
import { UriUtils } from "../../../base/common/uri.ts";

import type { IDiskFileSystem } from "./extHostDisk.ts";
import { readonlyError, resourceForError, toFileSystemError } from "./fileSystemErrors.ts";
import { diskBackend, type IFileSystemBackend, providerBackend, transfer } from "./fileSystemTransfer.ts";
import { FileSystemError } from "./vscodeTypes.ts";

/**
 * `file` goes straight to the subprocess disk, no RPC: the file lives on the same machine and
 * isn't a core buffer. Errors are {@link FileSystemError} with a VS Code `code`:
 * extensions catch them by `err.code === "FileNotFound"`.
 */
export type IFileSystemNamespace = Pick<
    vscode.FileSystem,
    | "stat"
    | "readFile"
    | "writeFile"
    | "createDirectory"
    | "readDirectory"
    | "delete"
    | "rename"
    | "copy"
    | "isWritableFileSystem"
>;

/** Here rather than in `workspaceNamespace`: scheme routing is tested without RPC. */
export class SubprocessFileSystemProviders {
    private readonly providers = new Map<string, vscode.FileSystemProvider>();
    private readonly readonlySchemes = new Set<string>();
    private readonly onDidChangeSchemesEmitter = new Emitter<void>();
    private readonly onDidChangeFileEmitter = new Emitter<vscode.Uri[]>();
    private readonly changeSubscriptions = new Map<string, vscode.Disposable>();

    /**
     * Beyond upstream, a provider without `writeFile` is also read-only: a JS extension
     * can build one, and there is no way to write to it.
     */
    public register(
        scheme: string,
        provider: vscode.FileSystemProvider,
        options?: { readonly isReadonly?: unknown },
    ): { dispose: () => void } {
        if (this.providers.has(scheme)) {
            throw new Error(`A filesystem provider for the scheme '${scheme}' is already registered.`);
        }
        this.providers.set(scheme, provider);
        // The type promises `writeFile`, but the provider comes from the extension's JS.
        const writable = typeof (provider as Partial<vscode.FileSystemProvider>).writeFile === "function";
        // `!!isReadonly` as upstream: both `true` and a MarkdownString with a reason.
        if (Boolean(options?.isReadonly) || !writable) {
            this.readonlySchemes.add(scheme);
        }
        // For git: HEAD/index moved, so the core resets its originals cache.
        this.changeSubscriptions.set(
            scheme,
            provider.onDidChangeFile((events) => {
                const uris = events.map((e) => e.uri);
                if (uris.length === 0) return;
                this.onDidChangeFileEmitter.fire(uris);
            }),
        );
        this.fireSchemesChanged();
        return {
            dispose: () => {
                if (this.providers.get(scheme) !== provider) return;
                this.providers.delete(scheme);
                this.readonlySchemes.delete(scheme);
                this.changeSubscriptions.get(scheme)?.dispose();
                this.changeSubscriptions.delete(scheme);
                this.fireSchemesChanged();
            },
        };
    }

    public get(scheme: string): vscode.FileSystemProvider | undefined {
        return this.providers.get(scheme);
    }

    public schemes(): string[] {
        return [...this.providers.keys()];
    }

    public readonly(): string[] {
        return [...this.readonlySchemes];
    }

    /** `undefined`: no provider for the scheme. */
    public isWritable(scheme: string): boolean | undefined {
        if (!this.providers.has(scheme)) return undefined;
        return !this.readonlySchemes.has(scheme);
    }

    public readonly onDidChangeSchemes = this.onDidChangeSchemesEmitter.event;

    public readonly onDidChangeFile = this.onDidChangeFileEmitter.event;

    private fireSchemesChanged(): void {
        this.onDidChangeSchemesEmitter.fire();
    }
}

/**
 * Writes to one resource reach the provider one at a time, in call order (upstream `ResourceQueue`).
 * The queue holds the parent `mkdirp` too, so two unawaited writes can't overtake each other.
 */
class ResourceWriteQueue {
    private readonly tails = new Map<string, Promise<void>>();

    public async queueFor(uri: vscode.Uri, task: () => Promise<void>): Promise<void> {
        const key = uri.toString();
        const run = (this.tails.get(key) ?? Promise.resolve()).then(task);
        const tail = run.catch(() => undefined);
        this.tails.set(key, tail);
        try {
            await run;
        } finally {
            if (this.tails.get(key) === tail) this.tails.delete(key);
        }
    }
}

export function createFileSystemNamespace(
    disk: IDiskFileSystem,
    providers?: SubprocessFileSystemProviders,
): IFileSystemNamespace {
    const writeQueue = new ResourceWriteQueue();

    function providerOf(uri: vscode.Uri): vscode.FileSystemProvider {
        const provider = providers?.get(uri.scheme);
        if (provider === undefined) throw FileSystemError.Unavailable(uri);
        return provider;
    }

    function backendOf(uri: vscode.Uri): IFileSystemBackend {
        if (uri.scheme === "file") return diskBackend(disk);
        // Stryker disable next-line OptionalChaining: equivalent — without a registry `providerOf` has already refused with `Unavailable`
        return providerBackend(providerOf(uri), providers?.isWritable(uri.scheme) === true);
    }

    /** Upstream: writing to a read-only FS is NoPermissions, the provider is not called. */
    function writableBackendOf(uri: vscode.Uri): IFileSystemBackend {
        const backend = backendOf(uri);
        if (!backend.writable) throw readonlyError(uri);
        return backend;
    }

    /** Upstream `_handleError`: whatever the provider throws reaches the extension as a `FileSystemError`. */
    async function onProvider<T>(op: () => T | Thenable<T>): Promise<T> {
        try {
            return await op();
        } catch (err) {
            throw toFileSystemError(err);
        }
    }

    async function transferOrDisk(
        mode: "move" | "copy",
        source: vscode.Uri,
        target: vscode.Uri,
        options: { readonly overwrite?: boolean } | undefined,
    ): Promise<void> {
        if (source.scheme === "file" && target.scheme === "file") {
            await (mode === "move" ? disk.rename(source, target, options) : disk.copy(source, target, options));
            return;
        }
        await onProvider(async () => {
            const sourceBackend = backendOf(source);
            const targetBackend = backendOf(target);
            await transfer({
                mode,
                source,
                sourceBackend,
                target,
                targetBackend,
                sameProvider: source.scheme === target.scheme ? providerOf(source) : undefined,
                overwrite: options?.overwrite ?? false,
            });
        });
    }

    return {
        stat: async (uri) => {
            if (uri.scheme !== "file") return await onProvider(() => providerOf(uri).stat(uri));
            return await disk.stat(uri);
        },
        readFile: async (uri) => {
            if (uri.scheme !== "file") return await onProvider(() => providerOf(uri).readFile(uri));
            return await disk.readFile(uri);
        },
        writeFile: async (uri, content) => {
            if (uri.scheme === "file") {
                await disk.writeFile(uri, content);
                return;
            }
            await onProvider(async () => {
                const backend = writableBackendOf(uri);
                await writeQueue.queueFor(uri, async () => {
                    await backend.mkdirp(UriUtils.dirname(uri));
                    await backend.writeFile(uri, content);
                });
            });
        },
        createDirectory: async (uri) => {
            if (uri.scheme === "file") {
                await disk.createDirectory(uri);
                return;
            }
            await onProvider(() => writableBackendOf(uri).mkdirp(uri));
        },
        readDirectory: async (uri) => {
            if (uri.scheme === "file") return await disk.readDirectory(uri);
            // A copy: the extension may mutate the result, the provider's data must not change.
            return await onProvider(async () => [...(await backendOf(uri).readDirectory(uri))]);
        },
        delete: async (uri, options) => {
            if (uri.scheme === "file") {
                await disk.delete(uri, options);
                return;
            }
            await onProvider(async () => {
                const backend = writableBackendOf(uri);
                // Upstream `FileService.doValidateDelete`: extension providers have no trash.
                if (options?.useTrash === true) {
                    throw new FileSystemError(
                        `Unable to delete file '${resourceForError(uri)}' via trash because provider does not support it.`,
                    );
                }
                await backend.delete(uri, options?.recursive ?? false);
            });
        },
        rename: async (source, target, options) => {
            await transferOrDisk("move", source, target, options);
        },
        copy: async (source, target, options) => {
            await transferOrDisk("copy", source, target, options);
        },
        // Unknown scheme: `undefined` ("the editor doesn't know such an FS"), as upstream.
        isWritableFileSystem: (scheme: string): boolean | undefined =>
            scheme === "file" ? true : providers?.isWritable(scheme),
    };
}
