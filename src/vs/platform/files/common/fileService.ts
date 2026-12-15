import { ResourceQueue } from "../../../base/common/async.ts";
import { Emitter } from "../../../base/common/event.ts";
import { Disposable, type IDisposable, toDisposable } from "../../../base/common/lifecycle.ts";
import { Uri } from "../../../base/common/uri.ts";

import {
    etag,
    FileOperation,
    FileOperationError,
    FileOperationResult,
    FilePermission,
    FileSystemProviderCapabilities,
    FileType,
    type FileWriteContent,
    type IDeleteOptions,
    type IFileContent,
    type IFileOperationEvent,
    type IFileService,
    type IFileStat,
    type IFileStatWithChildren,
    type IFileSystemProvider,
    type IFileSystemProviderActivationEvent,
    type IFileSystemProviderRegistrationEvent,
    type IReadFileOptions,
    isFileOperationError,
    type IStat,
    type IWriteFileOptions,
} from "./files.ts";

/**
 * On top of the provider: an etag guard against dirty writes, a per-resource write queue (two
 * saves in a row don't interleave), and "we did this" / "changed externally" events.
 */
export class FileService extends Disposable implements IFileService {
    public static dependencies = [] as const;

    private readonly providers = new Map<string, IFileSystemProvider>();
    /** Keyed by `uri.toString()`: a write to a resource runs strictly after the previous one (successful or not). */
    private readonly writeQueue = new ResourceQueue();

    private readonly onDidChangeFileSystemProviderRegistrationsEmitter = this.register(
        new Emitter<IFileSystemProviderRegistrationEvent>(),
    );
    public readonly onDidChangeFileSystemProviderRegistrations =
        this.onDidChangeFileSystemProviderRegistrationsEmitter.event;

    /** Per scheme, once: the participants' promises, settled. */
    private readonly activations = new Map<string, Promise<void>>();
    private readonly onWillActivateFileSystemProviderEmitter = this.register(
        new Emitter<IFileSystemProviderActivationEvent>(),
    );
    public readonly onWillActivateFileSystemProvider = this.onWillActivateFileSystemProviderEmitter.event;

    private readonly onDidRunOperationEmitter = this.register(new Emitter<IFileOperationEvent>());
    public readonly onDidRunOperation = this.onDidRunOperationEmitter.event;

    private readonly onDidFilesChangeEmitter = this.register(new Emitter<readonly Uri[]>());
    public readonly onDidFilesChange = this.onDidFilesChangeEmitter.event;

    public registerProvider(scheme: string, provider: IFileSystemProvider): IDisposable {
        if (this.providers.has(scheme)) {
            throw new Error(`file system provider for scheme "${scheme}" is already registered`);
        }
        this.providers.set(scheme, provider);
        // The change subscription lives exactly as long as the registration, otherwise
        // a dead extension host would keep waking consumers.
        const subscription = provider.onDidChangeFile((uris) => {
            if (uris.length > 0) this.onDidFilesChangeEmitter.fire(uris);
        });
        this.onDidChangeFileSystemProviderRegistrationsEmitter.fire({ scheme, added: true });
        // toDisposable unregisters exactly once, and the scheme can be taken again only
        // after that, so it can't hit someone else's registration.
        return toDisposable(() => {
            subscription.dispose();
            this.providers.delete(scheme);
            this.onDidChangeFileSystemProviderRegistrationsEmitter.fire({ scheme, added: false });
        });
    }

    public activateProvider(scheme: string): Promise<void> {
        let activation = this.activations.get(scheme);
        if (activation === undefined) {
            // Stryker disable next-line ArrayDeclaration: equivalent: allSettled settles a seeded non-promise at once, as it does an empty list
            const joiners: Promise<void>[] = [];
            this.onWillActivateFileSystemProviderEmitter.fire({
                scheme,
                join: (promise) => {
                    joiners.push(promise);
                },
            });
            // A failed participant (an extension's `activate` threw) ends the wait like a successful one.
            activation = Promise.allSettled(joiners).then(() => undefined);
            this.activations.set(scheme, activation);
        }
        // Upstream: a provider already here is not waited for, so `file` never waits for extensions.
        return this.providers.has(scheme) ? Promise.resolve() : activation;
    }

    public hasProvider(resource: Uri): boolean {
        return this.providers.has(resource.scheme);
    }

    public hasCapability(resource: Uri, capability: FileSystemProviderCapabilities): boolean {
        const provider = this.providers.get(resource.scheme);
        return provider !== undefined && (provider.capabilities & capability) !== 0;
    }

    public async stat(resource: Uri): Promise<IFileStat> {
        const provider = await this.provider(resource);
        if (provider.stat === undefined) throw unavailable("stat", resource);
        return toFileStat(resource, await provider.stat(resource));
    }

    public async exists(resource: Uri): Promise<boolean> {
        try {
            await this.stat(resource);
            return true;
        } catch {
            return false;
        }
    }

    public async resolve(resource: Uri): Promise<IFileStatWithChildren> {
        const stat = await this.stat(resource);
        if (!stat.isDirectory) return { ...stat, children: [] };
        const provider = await this.provider(resource);
        if (provider.readdir === undefined) throw unavailable("readdir", resource);
        const entries = await provider.readdir(resource);
        return {
            ...stat,
            children: entries.map(([name, type]) => ({ resource: Uri.joinPath(resource, name), name, type })),
        };
    }

    public async readFile(resource: Uri, options: IReadFileOptions = {}): Promise<IFileContent> {
        const provider = await this.provider(resource);
        if (provider.stat === undefined) {
            // A provider without stat (extension): metadata comes from the content itself.
            const value = await provider.readFile(resource);
            checkLimit(resource, value.byteLength, options.limit);
            return { ...toFileStat(resource, { type: FileType.File, mtime: 0, size: value.byteLength }), value };
        }
        // Stat before reading: a directory or a too-large file is rejected without being read.
        const stat = await provider.stat(resource);
        if ((stat.type & FileType.Directory) !== 0) {
            throw new FileOperationError(`'${resource.toString()}' is a directory`, FileOperationResult.IsDirectory);
        }
        checkLimit(resource, stat.size, options.limit);
        return { ...toFileStat(resource, stat), value: await provider.readFile(resource) };
    }

    public writeFile(resource: Uri, value: FileWriteContent, options: IWriteFileOptions = {}): Promise<IFileStat> {
        return this.writeQueue.queueFor(resource.toString(), async () => {
            const provider = await this.writable(resource, "writeFile");
            if (provider.writeFile === undefined || provider.stat === undefined) {
                throw unavailable("writeFile", resource);
            }
            let existing: IStat | undefined;
            try {
                existing = await provider.stat(resource);
            } catch (e) {
                if (!isFileOperationError(e, FileOperationResult.NotFound)) throw e;
            }
            if (existing !== undefined) throwIfFileIsReadonly(resource, existing);
            if (options.etag !== undefined && existing !== undefined && etag(existing) !== options.etag) {
                throw new FileOperationError(
                    `'${resource.toString()}' was modified on disk since it was read`,
                    FileOperationResult.ModifiedSince,
                );
            }
            const atomic =
                options.atomic === true &&
                (provider.capabilities & FileSystemProviderCapabilities.FileAtomicWrite) !== 0;
            await provider.writeFile(resource, value, { atomic });
            const written = toFileStat(resource, await provider.stat(resource));
            this.onDidRunOperationEmitter.fire({
                operation: existing === undefined ? FileOperation.Create : FileOperation.Write,
                resource,
            });
            return written;
        });
    }

    public async createFolder(resource: Uri): Promise<void> {
        const provider = await this.writable(resource, "mkdir");
        if (provider.mkdir === undefined) throw unavailable("mkdir", resource);
        await provider.mkdir(resource);
        this.onDidRunOperationEmitter.fire({ operation: FileOperation.Create, resource });
    }

    public async del(resource: Uri, options: IDeleteOptions = {}): Promise<void> {
        const provider = await this.writable(resource, "delete");
        if (provider.delete === undefined) throw unavailable("delete", resource);
        const useTrash = options.useTrash === true;
        if (useTrash && (provider.capabilities & FileSystemProviderCapabilities.Trash) === 0) {
            throw unavailable("trash", resource);
        }
        if (provider.stat !== undefined) throwIfFileIsReadonly(resource, await provider.stat(resource));
        await provider.delete(resource, { recursive: options.recursive === true, useTrash });
        this.onDidRunOperationEmitter.fire({ operation: FileOperation.Delete, resource });
    }

    public async move(source: Uri, target: Uri, overwrite = false): Promise<void> {
        const provider = await this.sameProvider(source, target, "rename");
        if (provider.rename === undefined) throw unavailable("rename", source);
        await provider.rename(source, target, { overwrite });
        this.onDidRunOperationEmitter.fire({ operation: FileOperation.Move, resource: source, target });
    }

    public async copy(source: Uri, target: Uri, overwrite = false): Promise<void> {
        const provider = await this.sameProvider(source, target, "copy");
        if (provider.copy === undefined) throw unavailable("copy", source);
        await provider.copy(source, target, { overwrite });
        this.onDidRunOperationEmitter.fire({ operation: FileOperation.Copy, resource: source, target });
    }

    /** Upstream `withProvider`: every operation first waits for the activation of its scheme, then asks once. */
    private async provider(resource: Uri): Promise<IFileSystemProvider> {
        await this.activateProvider(resource.scheme);
        const provider = this.providers.get(resource.scheme);
        if (provider === undefined) {
            throw new FileOperationError(
                `no file system provider for scheme "${resource.scheme}"`,
                FileOperationResult.Unavailable,
            );
        }
        return provider;
    }

    private async writable(resource: Uri, operation: string): Promise<IFileSystemProvider> {
        const provider = await this.provider(resource);
        if ((provider.capabilities & FileSystemProviderCapabilities.Readonly) !== 0) {
            throw new FileOperationError(
                `cannot ${operation} '${resource.toString()}': the file system is read-only`,
                FileOperationResult.PermissionDenied,
            );
        }
        return provider;
    }

    /** Move and copy stay within one provider: there are no cross-scheme consumers. */
    private async sameProvider(source: Uri, target: Uri, operation: string): Promise<IFileSystemProvider> {
        if (source.scheme !== target.scheme) throw unavailable(operation, target);
        return this.writable(source, operation);
    }
}

function toFileStat(resource: Uri, stat: IStat): IFileStat {
    return {
        resource,
        name: resource.path.slice(resource.path.lastIndexOf("/") + 1),
        type: stat.type,
        mtime: stat.mtime,
        size: stat.size,
        etag: etag(stat),
        isFile: (stat.type & FileType.File) !== 0,
        isDirectory: (stat.type & FileType.Directory) !== 0,
        isSymbolicLink: (stat.type & FileType.SymbolicLink) !== 0,
        readonly: isReadonlyStat(stat),
    };
}

function isReadonlyStat(stat: IStat): boolean {
    return ((stat.permissions ?? 0) & FilePermission.Readonly) !== 0;
}

/** Upstream: a file its provider marked read-only is not written or deleted, the provider is not called. */
function throwIfFileIsReadonly(resource: Uri, stat: IStat): void {
    if (isReadonlyStat(stat)) {
        throw new FileOperationError(
            `Unable to modify read-only file '${resource.toString(true)}'`,
            FileOperationResult.PermissionDenied,
        );
    }
}

function checkLimit(resource: Uri, size: number, limit: number | undefined): void {
    if (size > (limit ?? Infinity)) {
        throw new FileOperationError(
            `'${resource.toString()}' is too large (${String(size)} > ${String(limit)} bytes)`,
            FileOperationResult.TooLarge,
        );
    }
}

function unavailable(operation: string, resource: Uri): FileOperationError {
    return new FileOperationError(
        `'${operation}' is not supported for '${resource.toString()}'`,
        FileOperationResult.Unavailable,
    );
}
