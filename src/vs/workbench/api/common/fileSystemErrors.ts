import type * as vscode from "vscode";

import { FileSystemError } from "./vscodeTypes.ts";

/**
 * `Error.name` → code, upstream `_handleError` of `ExtHostConsumerFileSystem`. Both spellings: the
 * `vscode.FileSystemError` code (`FileNotFound`) and the core provider code (`EntryNotFound`).
 */
const CODE_BY_ERROR_NAME: Readonly<Record<string, string>> = {
    FileExists: "FileExists",
    EntryExists: "FileExists",
    FileNotFound: "FileNotFound",
    EntryNotFound: "FileNotFound",
    FileNotADirectory: "FileNotADirectory",
    EntryNotADirectory: "FileNotADirectory",
    FileIsADirectory: "FileIsADirectory",
    EntryIsADirectory: "FileIsADirectory",
    NoPermissions: "NoPermissions",
    Unavailable: "Unavailable",
};

/**
 * What a provider throws, as the extension sees it through `workspace.fs`: a `FileSystemError` stays
 * the same object, an `Error` named after a code gets that code, any other `Error` is `Unknown`.
 */
export function toFileSystemError(err: unknown): FileSystemError {
    if (err instanceof FileSystemError) return err;
    if (!(err instanceof Error)) return new FileSystemError(String(err));
    return new FileSystemError(err.message, CODE_BY_ERROR_NAME[err.name]);
}

/** Upstream `FileService.resourceForError`: a disk path for `file`, the readable URI otherwise. */
export function resourceForError(uri: vscode.Uri): string {
    return uri.scheme === "file" ? uri.fsPath : uri.toString(true);
}

/** Upstream `FileService.throwIfFileSystemIsReadonly`: the text the main thread answers with. */
export function readonlyError(uri: vscode.Uri): FileSystemError {
    return FileSystemError.NoPermissions(`Unable to modify read-only file '${resourceForError(uri)}'`);
}
