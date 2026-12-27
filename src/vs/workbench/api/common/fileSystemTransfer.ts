import type * as vscode from "vscode";

import { UriUtils } from "../../../base/common/uri.ts";

import type { IDiskFileSystem } from "./extHostDisk.ts";
import { asFileSystemError, readonlyError, resourceForError } from "./fileSystemErrors.ts";
import { FileSystemError, FileType, Uri } from "./vscodeTypes.ts";

/**
 * One side of a `workspace.fs` operation: the subprocess disk or an extension's provider. Upstream
 * does this in the main thread `FileService`; here both live in the subprocess, so no RPC.
 */
export interface IFileSystemBackend {
    readonly writable: boolean;
    /** The uri to compare by: two uris name one resource when these are equal (upstream `extUri.getComparisonKey`). */
    comparable(uri: vscode.Uri): vscode.Uri;
    stat(uri: vscode.Uri): Promise<vscode.FileStat>;
    readFile(uri: vscode.Uri): Promise<Uint8Array>;
    readDirectory(uri: vscode.Uri): Promise<[string, vscode.FileType][]>;
    /** Creates or overwrites; the parent folder exists. */
    writeFile(uri: vscode.Uri, content: Uint8Array): Promise<void>;
    /** One folder; the parent exists. */
    createDirectory(uri: vscode.Uri): Promise<void>;
    delete(uri: vscode.Uri, recursive: boolean): Promise<void>;
    /** Within this backend; the provider's own `rename`/`copy`. */
    rename?: (source: vscode.Uri, target: vscode.Uri, overwrite: boolean) => Promise<void>;
    copy?: (source: vscode.Uri, target: vscode.Uri, overwrite: boolean) => Promise<void>;
}

/**
 * The type promises these, but the provider comes from the extension's JS: a missing method is
 * `Unavailable`, not a `TypeError` that would reach the extension as `Unknown`.
 */
function assertProviderHas(
    provider: vscode.FileSystemProvider,
    method: "readDirectory" | "createDirectory" | "delete" | "rename",
    uri: vscode.Uri,
): void {
    if (typeof (provider as Partial<vscode.FileSystemProvider>)[method] !== "function") {
        throw FileSystemError.Unavailable(uri);
    }
}

/** Only the other side of a transfer across schemes: `file` to `file` goes to the disk as is. */
export function diskBackend(disk: IDiskFileSystem): IFileSystemBackend {
    return {
        writable: true,
        comparable: (uri) => uri,
        stat: async (uri) => await disk.stat(uri),
        readFile: async (uri) => await disk.readFile(uri),
        readDirectory: async (uri) => await disk.readDirectory(uri),
        writeFile: async (uri, content) => {
            await disk.writeFile(uri, content);
        },
        createDirectory: async (uri) => {
            await disk.createDirectory(uri);
        },
        delete: async (uri, recursive) => {
            await disk.delete(uri, { recursive });
        },
    };
}

/** Case-insensitive paths compare lowercased, as upstream `extUriIgnorePathCase`. */
export function providerBackend(
    provider: vscode.FileSystemProvider,
    { writable, isCaseSensitive }: { readonly writable: boolean; readonly isCaseSensitive: boolean },
): IFileSystemBackend {
    const backend: IFileSystemBackend = {
        writable,
        comparable: (uri) => (isCaseSensitive ? uri : uri.with({ path: uri.path.toLowerCase() })),
        stat: async (uri) => await provider.stat(uri),
        readFile: async (uri) => await provider.readFile(uri),
        readDirectory: async (uri) => {
            assertProviderHas(provider, "readDirectory", uri);
            return await provider.readDirectory(uri);
        },
        writeFile: async (uri, content) => {
            await provider.writeFile(uri, content, { create: true, overwrite: true });
        },
        createDirectory: async (uri) => {
            assertProviderHas(provider, "createDirectory", uri);
            await provider.createDirectory(uri);
        },
        delete: async (uri, recursive) => {
            assertProviderHas(provider, "delete", uri);
            await provider.delete(uri, { recursive });
        },
        rename: async (source, target, overwrite) => {
            assertProviderHas(provider, "rename", source);
            await provider.rename(source, target, { overwrite });
        },
    };
    const copy = provider.copy?.bind(provider);
    if (copy !== undefined) {
        backend.copy = async (source, target, overwrite) => {
            await copy(source, target, { overwrite });
        };
    }
    return backend;
}

/** Upstream `ExtHostConsumerFileSystem.mkdirp`: up by `stat` to an existing folder, then create down. */
export async function mkdirp(backend: IFileSystemBackend, directory: vscode.Uri): Promise<void> {
    const missing: string[] = [];
    let current = directory;
    while (UriUtils.dirname(current).path !== current.path) {
        try {
            const stat = await backend.stat(current);
            if ((stat.type & FileType.Directory) === 0) {
                throw FileSystemError.FileExists(
                    `Unable to create folder '${resourceForError(current)}' that already exists but is not a directory`,
                );
            }
            break;
        } catch (err) {
            if (asFileSystemError(err).code !== "FileNotFound") throw err;
            missing.push(UriUtils.basename(current));
            current = UriUtils.dirname(current);
        }
    }
    for (const name of missing.reverse()) {
        current = Uri.joinPath(current, name);
        try {
            await backend.createDirectory(current);
        } catch (err) {
            // Tolerated as upstream (and `fs.mkdir({ recursive: true })`): a concurrent call made it first.
            if (asFileSystemError(err).code !== "FileExists") throw err;
        }
    }
}

/**
 * `candidate` is a folder above `resource` (upstream `extUri.isEqualOrParent`; `transfer` handles equal uris
 * itself). By path only; both uris are already `comparable`.
 */
function isInside(resource: vscode.Uri, candidate: vscode.Uri): boolean {
    if (resource.authority !== candidate.authority) return false;
    const prefix = candidate.path.endsWith("/") ? candidate.path : `${candidate.path}/`;
    return resource.path.startsWith(prefix);
}

async function exists(backend: IFileSystemBackend, uri: vscode.Uri): Promise<boolean> {
    try {
        await backend.stat(uri);
        return true;
    } catch {
        return false;
    }
}

/**
 * Upstream `FileService.move`/`copy` → `doMoveCopy`: the checks and their texts in the same order.
 * One scheme means one backend: its own `rename`/`copy`; otherwise a walk, and a move deletes the source.
 */
export async function transfer(
    move: boolean,
    [source, from]: readonly [vscode.Uri, IFileSystemBackend],
    [target, to]: readonly [vscode.Uri, IFileSystemBackend],
    overwrite: boolean,
): Promise<void> {
    if (move && !from.writable) throw readonlyError(source);
    if (!to.writable) throw readonlyError(target);
    if (source.toString() === target.toString()) return;

    const sameBackend = source.scheme === target.scheme;
    const s = resourceForError(source);
    const d = resourceForError(target);
    const comparableSource = from.comparable(source);
    const comparableTarget = to.comparable(target);
    // The strings differ, so only the case does: the target is the source itself and must not be deleted.
    const sameResource = comparableSource.toString() === comparableTarget.toString();
    if (sameResource && !move) {
        throw new FileSystemError(
            `Unable to copy when source '${s}' is same as target '${d}' with different path case on a case insensitive file system`,
        );
    }
    if (sameBackend && !sameResource && isInside(comparableTarget, comparableSource)) {
        throw new FileSystemError(`Unable to move/copy when source '${s}' is parent of target '${d}'.`);
    }
    if (!sameResource && (await exists(to, target))) {
        if (!overwrite) {
            throw FileSystemError.FileExists(
                `Unable to move/copy '${s}' because target '${d}' already exists at destination.`,
            );
        }
        if (sameBackend && isInside(comparableSource, comparableTarget)) {
            throw new FileSystemError(
                `Unable to move/copy '${s}' into '${d}' since a file would replace the folder it is contained in.`,
            );
        }
        await to.delete(target, true);
    }
    await mkdirp(to, UriUtils.dirname(target));

    const native = sameBackend ? (move ? to.rename : to.copy) : undefined;
    if (native !== undefined) {
        await native(source, target, overwrite);
        return;
    }
    await copyTree(from, source, to, target);
    if (move) await from.delete(source, true);
}

/**
 * Each node is `stat`-ed, as upstream `doCopyFolder` resolves each child: `stat` follows a symlink, while
 * `readDirectory` of the disk lists a symlinked folder as `SymbolicLink` alone.
 */
async function copyTree(
    from: IFileSystemBackend,
    source: vscode.Uri,
    to: IFileSystemBackend,
    target: vscode.Uri,
): Promise<void> {
    if (((await from.stat(source)).type & FileType.Directory) === 0) {
        await to.writeFile(target, await from.readFile(source));
        return;
    }
    await to.createDirectory(target);
    for (const [name] of await from.readDirectory(source)) {
        await copyTree(from, Uri.joinPath(source, name), to, Uri.joinPath(target, name));
    }
}
