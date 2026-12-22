import * as path from "node:path";

import { parse as parseJsonc } from "jsonc-parser";

import { setProperty } from "../../../base/common/jsonEdit.ts";

import {
    isSamePath,
    type IWorkspaceFileFolder,
    parseWorkspaceFile,
    resolveStoredFolder,
    WORKSPACE_FILE_SETTINGS_KEY,
} from "./workspaceFile.ts";

/**
 * Edits of the `folders` list of a `.code-workspace` file (upstream `WorkspaceService.doUpdateFolders`): the list is
 * replaced, everything around it keeps its text, comments included.
 *
 * Both return the content as is when there is nothing to change.
 *
 * @throws {WorkspaceFileError} the file has parse errors or no `folders` list: it must not be edited
 */
export function addStoredFolder(content: string, filePath: string, folder: string): string {
    const { folders } = parseWorkspaceFile(content, filePath);
    if (folders.some((existing) => isSamePath(existing.path, folder))) return content;
    return setProperty(
        content,
        ["folders"],
        [...storedFolders(content), { path: storedFolderPath(path.dirname(filePath), folder) }],
    );
}

export function removeStoredFolders(content: string, filePath: string, folders: readonly string[]): string {
    parseWorkspaceFile(content, filePath);
    const stored = storedFolders(content);
    // An entry that names no folder is not ours to drop.
    const kept = stored.filter((entry) => {
        const folder = resolveStoredFolder(entry, path.dirname(filePath));
        return folder === undefined || !folders.some((removed) => isSamePath(removed, folder));
    });
    return kept.length === stored.length ? content : setProperty(content, ["folders"], kept);
}

/**
 * The text of a new workspace file (upstream `newUntitledWorkspace`), tab-indented as upstream's.
 *
 * @param absolute an untitled workspace keeps absolute paths: its file is going to move
 */
export function createStoredWorkspace(
    filePath: string,
    folders: readonly IWorkspaceFileFolder[],
    options: {
        readonly absolute?: boolean;
        readonly settings?: Readonly<Record<string, unknown>> | undefined;
    } = {},
): string {
    const stored = folders.map((folder) => ({
        ...(folder.name === path.basename(folder.path) ? {} : { name: folder.name }),
        path: options.absolute ? folder.path : storedFolderPath(path.dirname(filePath), folder.path),
    }));
    return JSON.stringify({ folders: stored, [WORKSPACE_FILE_SETTINGS_KEY]: options.settings }, null, "\t");
}

/**
 * Upstream `rewriteWorkspaceFileForNewLocation`: the content for a copy of the file at `to`. A relative path is
 * rewritten to lead to the same folder; an absolute one stays, unless the workspace was untitled: there it was not the
 * user's choice. Path by path, so the comments inside the list survive too.
 *
 * @throws {WorkspaceFileError} as the other edits
 */
export function relocateStoredFolders(content: string, from: string, to: string, fromUntitled: boolean): string {
    parseWorkspaceFile(content, from);
    let next = content;
    for (const [index, entry] of storedFolders(content).entries()) {
        const stored = (entry as { readonly path?: unknown } | null)?.path;
        // An empty path names no folder; a `uri` entry has no other form.
        if (typeof stored !== "string" || stored === "") continue;
        if (path.isAbsolute(stored) && !fromUntitled) continue;
        const folder = path.resolve(path.dirname(from), stored);
        next = setProperty(next, ["folders", index, "path"], storedFolderPath(path.dirname(to), folder));
    }
    return next;
}

/** Upstream `getStoredWorkspaceFolder`: relative to the file whenever possible, with `/` on every platform. */
function storedFolderPath(baseDir: string, folder: string): string {
    return path.relative(baseDir, folder).split(path.sep).join("/") || ".";
}

/** Raw entries of a file that {@link parseWorkspaceFile} has accepted. */
function storedFolders(content: string): readonly unknown[] {
    return (parseJsonc(content) as { readonly folders: readonly unknown[] }).folders;
}
