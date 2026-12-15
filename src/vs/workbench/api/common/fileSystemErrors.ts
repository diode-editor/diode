import type * as vscode from "vscode";

import { FileSystemError, PROVIDER_CODE_NAME } from "./vscodeTypes.ts";

/**
 * `Error.name` → code, upstream `_handleError` of `ExtHostConsumerFileSystem`. Both spellings: the
 * `vscode.FileSystemError` code (`FileNotFound`) and the core provider code (`EntryNotFound`).
 */
const CODE_BY_ERROR_NAME: ReadonlyMap<string, string> = new Map(
    Object.entries(PROVIDER_CODE_NAME).flatMap(([code, name]) => [
        [code, code],
        [name, code],
    ]),
);

/**
 * What a provider throws, as the extension sees it through `workspace.fs`: a `FileSystemError` stays
 * the same object, an `Error` named after a code gets that code, any other `Error` is `Unknown`.
 */
export function asFileSystemError(err: unknown): FileSystemError {
    if (err instanceof FileSystemError) return err;
    if (!(err instanceof Error)) return new FileSystemError(String(err));
    return new FileSystemError(err.message, CODE_BY_ERROR_NAME.get(err.name));
}

/** Upstream `FileService.resourceForError`: a disk path for `file`, the readable URI otherwise. */
export function resourceForError(uri: vscode.Uri): string {
    return uri.scheme === "file" ? uri.fsPath : uri.toString(true);
}

/** Upstream `FileService.throwIfFileSystemIsReadonly`: the text the main thread answers with. */
export function readonlyError(uri: vscode.Uri): FileSystemError {
    return FileSystemError.NoPermissions(`Unable to modify read-only file '${resourceForError(uri)}'`);
}
