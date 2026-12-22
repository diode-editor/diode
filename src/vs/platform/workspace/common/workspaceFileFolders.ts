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

export interface IStoredFoldersUpdate {
    readonly remove?: readonly string[];
    readonly add?: readonly IWorkspaceFileFolder[];
    /** Among the folders left after the removal; without it, or past the end, the new ones go last. */
    readonly index?: number;
}

/**
 * Edits of the `folders` list of a `.code-workspace` file (upstream `WorkspaceService.doUpdateFolders`): the list is
 * replaced, everything around it keeps its text, comments included.
 *
 * A folder in both lists moves and takes the new name; one that is already there is not added twice. The content comes
 * back as is when there is nothing to change.
 *
 * @throws {WorkspaceFileError} the file has parse errors or no `folders` list: it must not be edited
 */
export function updateStoredFolders(content: string, filePath: string, update: IStoredFoldersUpdate): string {
    const { remove = [], add = [], index = Infinity } = update;
    const baseDir = path.dirname(filePath);
    const isRemoved = (folder: string): boolean => remove.some((removed) => isSamePath(removed, folder));
    const folders = parseWorkspaceFile(content, filePath).folders.filter((folder) => !isRemoved(folder.path));
    const stored = storedFolders(content);
    // An entry that names no folder is not ours to drop.
    const kept = stored.filter((entry) => {
        const folder = resolveStoredFolder(entry, baseDir);
        return folder === undefined || !isRemoved(folder);
    });
    const added = add.filter((folder) => !folders.some((existing) => isSamePath(existing.path, folder.path)));
    if (added.length === 0 && kept.length === stored.length) return content;
    const next = folders.at(index);
    const position =
        next === undefined ? kept.length : kept.findIndex((entry) => resolveStoredFolder(entry, baseDir) === next.path);
    const entries = added.map((folder) => storedFolder(folder, storedFolderPath(baseDir, folder.path)));
    return setProperty(content, ["folders"], kept.toSpliced(position, 0, ...entries));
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
    const stored = folders.map((folder) =>
        storedFolder(folder, options.absolute ? folder.path : storedFolderPath(path.dirname(filePath), folder.path)),
    );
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

/** The name is written only where it differs from the folder's own. */
function storedFolder(folder: IWorkspaceFileFolder, storedPath: string): { readonly name?: string; path: string } {
    return { ...(folder.name === path.basename(folder.path) ? {} : { name: folder.name }), path: storedPath };
}

/** Upstream `getStoredWorkspaceFolder`: relative to the file whenever possible, with `/` on every platform. */
function storedFolderPath(baseDir: string, folder: string): string {
    return path.relative(baseDir, folder).split(path.sep).join("/") || ".";
}

/** Raw entries of a file that {@link parseWorkspaceFile} has accepted. */
function storedFolders(content: string): readonly unknown[] {
    return (parseJsonc(content) as { readonly folders: readonly unknown[] }).folders;
}
