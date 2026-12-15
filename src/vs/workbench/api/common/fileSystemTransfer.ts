import type * as vscode from "vscode";

import { UriUtils } from "../../../base/common/uri.ts";

import type { IDiskFileSystem } from "./extHostDisk.ts";
import { readonlyError, resourceForError, toFileSystemError } from "./fileSystemErrors.ts";
import { FileSystemError, FileType, Uri } from "./vscodeTypes.ts";

/**
 * One side of a `workspace.fs` operation: the subprocess disk or an extension's provider. Upstream
 * does this in the main thread `FileService`; here both live in the subprocess, so no RPC.
 */
export interface IFileSystemBackend {
    readonly writable: boolean;
    stat(uri: vscode.Uri): Promise<vscode.FileStat>;
    readFile(uri: vscode.Uri): Promise<Uint8Array>;
    readDirectory(uri: vscode.Uri): Promise<[string, vscode.FileType][]>;
    /** Creates or overwrites; the parent folder exists. */
    writeFile(uri: vscode.Uri, content: Uint8Array): Promise<void>;
    /** One folder; the parent exists. */
    createDirectory(uri: vscode.Uri): Promise<void>;
    /** The folder and its missing ancestors; an existing folder is fine. */
    mkdirp(uri: vscode.Uri): Promise<void>;
    delete(uri: vscode.Uri, recursive: boolean): Promise<void>;
}

type OptionalProviderMethod = "readDirectory" | "createDirectory" | "delete" | "rename";

/**
 * The type promises these, but the provider comes from the extension's JS: a missing method is
 * `Unavailable`, not a `TypeError` that would reach the extension as `Unknown`.
 */
export function assertProviderHas(
    provider: vscode.FileSystemProvider,
    method: OptionalProviderMethod,
    uri: vscode.Uri,
): void {
    if (typeof (provider as Partial<vscode.FileSystemProvider>)[method] !== "function") {
        throw FileSystemError.Unavailable(uri);
    }
}

export function diskBackend(disk: IDiskFileSystem): IFileSystemBackend {
    return {
        writable: true,
        stat: async (uri) => await disk.stat(uri),
        readFile: async (uri) => await disk.readFile(uri),
        readDirectory: async (uri) => await disk.readDirectory(uri),
        writeFile: async (uri, content) => {
            await disk.writeFile(uri, content);
        },
        createDirectory: async (uri) => {
            await disk.createDirectory(uri);
        },
        mkdirp: async (uri) => {
            await disk.createDirectory(uri);
        },
        delete: async (uri, recursive) => {
            await disk.delete(uri, { recursive });
        },
    };
}

export function providerBackend(provider: vscode.FileSystemProvider, writable: boolean): IFileSystemBackend {
    return {
        writable,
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
        mkdirp: async (uri) => {
            await mkdirp(provider, uri);
        },
        delete: async (uri, recursive) => {
            assertProviderHas(provider, "delete", uri);
            await provider.delete(uri, { recursive });
        },
    };
}

/** Upstream `ExtHostConsumerFileSystem.mkdirp`: up by `stat` to an existing folder, then create down. */
async function mkdirp(provider: vscode.FileSystemProvider, directory: vscode.Uri): Promise<void> {
    const missing: string[] = [];
    let current = directory;
    while (UriUtils.dirname(current).path !== current.path) {
        try {
            const stat = await provider.stat(current);
            if ((stat.type & FileType.Directory) === 0) {
                throw FileSystemError.FileExists(
                    `Unable to create folder '${resourceForError(current)}' that already exists but is not a directory`,
                );
            }
            break;
        } catch (err) {
            if (toFileSystemError(err).code !== "FileNotFound") throw err;
            missing.push(UriUtils.basename(current));
            current = UriUtils.dirname(current);
        }
    }
    for (const name of missing.reverse()) {
        current = Uri.joinPath(current, name);
        assertProviderHas(provider, "createDirectory", current);
        try {
            await provider.createDirectory(current);
        } catch (err) {
            // Tolerated as upstream (and `fs.mkdir({ recursive: true })`): a concurrent call made it first.
            if (toFileSystemError(err).code !== "FileExists") throw err;
        }
    }
}

/** Case-sensitive: `isCaseSensitive` of the registration is ignored (API-COVERAGE). */
function isEqualOrParent(resource: vscode.Uri, candidate: vscode.Uri): boolean {
    if (resource.authority !== candidate.authority) return false;
    const prefix = candidate.path.endsWith("/") ? candidate.path : `${candidate.path}/`;
    return resource.path === candidate.path || resource.path.startsWith(prefix);
}

export interface ITransfer {
    readonly mode: "move" | "copy";
    readonly source: vscode.Uri;
    readonly sourceBackend: IFileSystemBackend;
    readonly target: vscode.Uri;
    readonly targetBackend: IFileSystemBackend;
    /** The provider of both sides when they share a scheme: `rename`/`copy` go to it directly. */
    readonly sameProvider: vscode.FileSystemProvider | undefined;
    readonly overwrite: boolean;
}

/** Upstream `FileService.move`/`copy` → `doMoveCopy`: the checks and their texts in the same order. */
export async function transfer(t: ITransfer): Promise<void> {
    const { source, target, sameProvider } = t;
    if (t.mode === "move" && !t.sourceBackend.writable) throw readonlyError(source);
    if (!t.targetBackend.writable) throw readonlyError(target);
    if (source.toString() === target.toString()) return;

    const s = resourceForError(source);
    const d = resourceForError(target);
    if (sameProvider !== undefined && isEqualOrParent(target, source)) {
        throw new FileSystemError(`Unable to move/copy when source '${s}' is parent of target '${d}'.`);
    }
    const exists = await t.targetBackend.stat(target).then(
        () => true,
        () => false,
    );
    if (exists) {
        if (!t.overwrite) {
            throw FileSystemError.FileExists(
                `Unable to move/copy '${s}' because target '${d}' already exists at destination.`,
            );
        }
        if (sameProvider !== undefined && isEqualOrParent(source, target)) {
            throw new FileSystemError(
                `Unable to move/copy '${s}' into '${d}' since a file would replace the folder it is contained in.`,
            );
        }
        await t.targetBackend.delete(target, true);
    }
    await t.targetBackend.mkdirp(UriUtils.dirname(target));

    if (sameProvider !== undefined) {
        if (t.mode === "move") {
            assertProviderHas(sameProvider, "rename", source);
            await sameProvider.rename(source, target, { overwrite: t.overwrite });
            return;
        }
        if (sameProvider.copy !== undefined) {
            await sameProvider.copy(source, target, { overwrite: t.overwrite });
            return;
        }
    }
    await copyTree(t.sourceBackend, source, t.targetBackend, target);
    if (t.mode === "move") await t.sourceBackend.delete(source, true);
}

async function copyTree(
    from: IFileSystemBackend,
    source: vscode.Uri,
    to: IFileSystemBackend,
    target: vscode.Uri,
): Promise<void> {
    const stat = await from.stat(source);
    if ((stat.type & FileType.Directory) === 0) {
        await to.writeFile(target, await from.readFile(source));
        return;
    }
    await to.createDirectory(target);
    for (const [name] of await from.readDirectory(source)) {
        await copyTree(from, Uri.joinPath(source, name), to, Uri.joinPath(target, name));
    }
}
