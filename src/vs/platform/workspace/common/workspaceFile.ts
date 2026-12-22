import * as path from "node:path";

import { parse as parseJsonc, type ParseError, printParseErrorCode } from "jsonc-parser";

import { distinct } from "../../../base/common/arrays.ts";
import { Uri } from "../../../base/common/uri.ts";

/**
 * `*.code-workspace` (upstream's `IStoredWorkspace`): the window's folders, any number of them, and a
 * committed settings set with its own project identity. The `extensions` and `tasks` sections are not read.
 */

export const WORKSPACE_EXTENSION = "code-workspace";

export function hasWorkspaceFileExtension(filePath: string): boolean {
    return path.extname(filePath) === `.${WORKSPACE_EXTENSION}`;
}

/** Upstream `UNTITLED_WORKSPACE_NAME`. */
export const UNTITLED_WORKSPACE_NAME = "workspace.json";

/** Upstream `ILabelService.getWorkspaceLabel` of an untitled workspace. */
export const UNTITLED_WORKSPACE_LABEL = "Untitled (Workspace)";

/** The file of a workspace the user has not saved yet: `<untitledWorkspacesHome>/<id>/workspace.json`. */
export function isUntitledWorkspaceFile(filePath: string, untitledWorkspacesHome: string | undefined): boolean {
    return (
        untitledWorkspacesHome !== undefined &&
        path.basename(filePath) === UNTITLED_WORKSPACE_NAME &&
        isSamePath(path.dirname(path.dirname(filePath)), untitledWorkspacesHome)
    );
}

/**
 * A path for a new untitled workspace; the id is made as upstream's. In the form `Uri.fsPath` gives (a lowercase drive
 * letter): Reload Window passes that one on, and the state store is keyed by the path as it is spelled.
 */
export function newUntitledWorkspaceFile(untitledWorkspacesHome: string): string {
    const id = String(Date.now() + Math.round(Math.random() * 1000));
    return Uri.file(path.join(untitledWorkspacesHome, id, UNTITLED_WORKSPACE_NAME)).fsPath;
}

/**
 * Upstream `doParseStoredWorkspace`: whether a workspace can be made out in the text at all. More tolerant than
 * {@link parseWorkspaceFile}: a file with a half-typed edit still counts, the window it belongs to may be open.
 */
export function isStoredWorkspace(content: string): boolean {
    return Array.isArray(field(parseJsonc(content), "folders"));
}

/** By uri, which lowers a drive letter: `D:` and `d:` are one path. */
export function isSamePath(a: string, b: string): boolean {
    return Uri.file(a).toString() === Uri.file(b).toString();
}

/** Key of the settings block in a workspace file (upstream's `settings`). */
export const WORKSPACE_FILE_SETTINGS_KEY = "settings";

export interface IWorkspaceFileFolder {
    /** Absolute (a relative `path` resolves against the file's directory). */
    readonly path: string;
    /** `name` of the entry, otherwise the path's basename. */
    readonly name: string;
}

/** A parsed workspace file. */
export interface IWorkspaceFileContents {
    /** In the file's order, without duplicates. May be empty: a workspace without folders is still a workspace. */
    readonly folders: readonly IWorkspaceFileFolder[];
}

/** The workspace file can't be opened: missing, broken JSON, no `folders` list. */
export class WorkspaceFileError extends Error {}

/**
 * Parses the contents of the workspace file `filePath` (an absolute path; relative folder
 * paths resolve against it, upstream's `toWorkspaceFolders`). A pure function: the caller
 * reads the file. An entry that names no folder on disk is skipped, as upstream skips an invalid one.
 *
 * @throws {WorkspaceFileError} the file can't be opened; the message is fit to show a human as is
 */
export function parseWorkspaceFile(content: string, filePath: string): IWorkspaceFileContents {
    const errors: ParseError[] = [];
    const parsed: unknown = parseJsonc(content, errors, { allowTrailingComma: true });
    const firstError = errors.at(0);
    if (firstError !== undefined) {
        throw new WorkspaceFileError(
            `Invalid workspace file ${filePath}: ${printParseErrorCode(firstError.error)} at offset ${String(firstError.offset)}`,
        );
    }
    const folders = field(parsed, "folders");
    if (!Array.isArray(folders)) {
        throw new WorkspaceFileError(`Workspace file ${filePath} has no folders`);
    }
    const valid: IWorkspaceFileFolder[] = [];
    for (const entry of folders as readonly unknown[]) {
        const name = field(entry, "name");
        // Upstream's `isStoredWorkspaceFolder`: a falsy name counts as none, any other non-string spoils the entry.
        if (name && typeof name !== "string") continue;
        const folder = resolveStoredFolder(entry, path.dirname(filePath));
        if (folder === undefined) continue;
        valid.push({
            path: folder,
            name: typeof name === "string" && name !== "" ? name : path.basename(folder),
        });
    }
    // The uri lowers a drive letter: `D:` and `d:` are one folder.
    return { folders: distinct(valid, (folder) => Uri.file(folder.path).toString()) };
}

/**
 * Reads and parses a workspace file: everything needed to open it, and every
 * reason it can't be opened as a single {@link WorkspaceFileError}. Shared by startup (`diode
 * web.code-workspace`) and the Open Workspace from File command. The folders aren't checked on
 * disk: as upstream, the window opens and Explorer marks the missing one.
 *
 * @param readText `fs` in the main process, `IFileService` in the command; rejects if the file is unreadable
 */
export async function loadWorkspaceFile(
    filePath: string,
    readText: (filePath: string) => Promise<string>,
): Promise<IWorkspaceFileContents> {
    let content: string;
    try {
        content = await readText(filePath);
    } catch {
        throw new WorkspaceFileError(`Workspace file does not exist or cannot be read: ${filePath}`);
    }
    return parseWorkspaceFile(content, filePath);
}

/**
 * Folder path from a `{ path }` or `{ uri }` entry (upstream's `isRawFileWorkspaceFolder` / `isRawUriWorkspaceFolder`).
 * A string `path` decides alone, even an empty one: `uri` is not a fallback for it.
 */
export function resolveStoredFolder(entry: unknown, baseDir: string): string | undefined {
    const folderPath = field(entry, "path");
    if (typeof folderPath === "string") return folderPath === "" ? undefined : path.resolve(baseDir, folderPath);
    const folderUri = field(entry, "uri");
    if (typeof folderUri === "string") {
        const uri = Uri.parse(folderUri);
        if (uri.scheme === "file") return path.resolve(uri.fsPath);
    }
    return undefined;
}

/**
 * Display name of a workspace from its file: the basename without extension
 * (upstream's `getWorkspaceLabel`: `web.code-workspace` → `web`).
 */
export function workspaceFileLabel(filePath: string): string {
    return path.basename(filePath, `.${WORKSPACE_EXTENSION}`);
}

/**
 * A field of a parsed JSON value. `null` and primitives have no fields, so they give
 * `undefined`, like an object without that field; arrays have no named fields either.
 */
function field(value: unknown, key: string): unknown {
    return (value as Record<string, unknown> | null | undefined)?.[key];
}
