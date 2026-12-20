import type * as vscode from "vscode";

import { ResourceQueue } from "../../../base/common/async.ts";
import { Emitter } from "../../../base/common/event.ts";
import { UriUtils } from "../../../base/common/uri.ts";

import type { IDiskFileSystem } from "./extHostDisk.ts";
import { asFileSystemError, readonlyError, resourceForError } from "./fileSystemErrors.ts";
import { diskBackend, type IFileSystemBackend, mkdirp, providerBackend, transfer } from "./fileSystemTransfer.ts";
import { FilePermission, FileSystemError } from "./vscodeTypes.ts";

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
 * Upstream `fileService.withProvider`: asks the main side to activate `onFileSystem:<scheme>` and resolves once that
 * activation settled. The extension's provider registers in this very process, so it is here by then.
 */
export type FileSystemProviderActivator = (scheme: string) => Promise<void>;

export function createFileSystemNamespace(
    disk: IDiskFileSystem,
    providers?: SubprocessFileSystemProviders,
    activateProvider?: FileSystemProviderActivator,
): IFileSystemNamespace {
    /**
     * Writes to one resource reach the provider one at a time, in call order (upstream `_writeQueue`).
     * The queue holds the parent `mkdirp` too, so two unawaited writes can't overtake each other.
     */
    const writeQueue = new ResourceQueue();
    const onDisk = diskBackend(disk);

    /**
     * `file` is the disk; any other scheme needs a provider. A scheme without one activates `onFileSystem:<scheme>`
     * and is looked up again; still none (or the activation failed) is `Unavailable`, upstream `ENOPRO`.
     */
    async function backendOf(uri: vscode.Uri): Promise<IFileSystemBackend> {
        if (uri.scheme === "file") return onDisk;
        if (providers?.get(uri.scheme) === undefined) {
            // A dead host or a failed activation is the same as no provider.
            await activateProvider?.(uri.scheme).catch(() => undefined);
        }
        const provider = providers?.get(uri.scheme);
        if (provider === undefined) throw FileSystemError.Unavailable(uri);
        // Stryker disable next-line OptionalChaining: equivalent — without a registry the line above has already refused with `Unavailable`
        return providerBackend(provider, providers?.isWritable(uri.scheme) === true);
    }

    /** Upstream: writing to a read-only FS is NoPermissions, the provider is not called. */
    async function writableBackendOf(uri: vscode.Uri): Promise<IFileSystemBackend> {
        const backend = await backendOf(uri);
        if (!backend.writable) throw readonlyError(uri);
        return backend;
    }

    /**
     * Upstream `_handleError`: whatever a provider throws reaches the extension as a `FileSystemError`.
     * Disk errors already are one and pass as they are.
     */
    async function mapErrors<T>(op: () => Promise<T>): Promise<T> {
        try {
            return await op();
        } catch (err) {
            throw asFileSystemError(err);
        }
    }

    async function moveOrCopy(
        move: boolean,
        source: vscode.Uri,
        target: vscode.Uri,
        options: { readonly overwrite?: boolean } | undefined,
    ): Promise<void> {
        if (source.scheme === "file" && target.scheme === "file") {
            await (move ? disk.rename(source, target, options) : disk.copy(source, target, options));
            return;
        }
        await mapErrors(async () => {
            const from = await backendOf(source);
            const to = await backendOf(target);
            await transfer(move, [source, from], [target, to], options?.overwrite ?? false);
        });
    }

    return {
        // Upstream: only exactly `Readonly` reaches the extension; a mask or an internal flag reads as none.
        stat: async (uri) => {
            const stat = await mapErrors(async () => await (await backendOf(uri)).stat(uri));
            // The provider's JS may give anything here.
            const permissions: unknown = stat.permissions;
            return {
                ...stat,
                permissions: permissions === FilePermission.Readonly ? FilePermission.Readonly : undefined,
            };
        },
        readFile: async (uri) => await mapErrors(async () => await (await backendOf(uri)).readFile(uri)),
        // A copy: the extension may mutate the result, the provider's data must not change.
        readDirectory: async (uri) =>
            await mapErrors(async () => [...(await (await backendOf(uri)).readDirectory(uri))]),
        writeFile: async (uri, content) => {
            await mapErrors(async () => {
                const backend = await writableBackendOf(uri);
                await writeQueue.queueFor(uri.toString(), async () => {
                    await mkdirp(backend, UriUtils.dirname(uri));
                    await backend.writeFile(uri, content);
                });
            });
        },
        createDirectory: async (uri) => {
            await mapErrors(async () => {
                await mkdirp(await writableBackendOf(uri), uri);
            });
        },
        delete: async (uri, options) => {
            if (uri.scheme === "file") {
                await disk.delete(uri, options);
                return;
            }
            await mapErrors(async () => {
                const backend = await writableBackendOf(uri);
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
            await moveOrCopy(true, source, target, options);
        },
        copy: async (source, target, options) => {
            await moveOrCopy(false, source, target, options);
        },
        // Unknown scheme: `undefined` ("the editor doesn't know such an FS"), as upstream; synchronous, so it activates nothing.
        isWritableFileSystem: (scheme: string): boolean | undefined =>
            scheme === "file" ? true : providers?.isWritable(scheme),
    };
}
