import * as path from "node:path";

import { parse as parseJsonc } from "jsonc-parser";

import { setProperty } from "../../../base/common/jsonEdit.ts";
import { Uri } from "../../../base/common/uri.ts";

import { parseWorkspaceFile, resolveStoredFolder } from "./workspaceFile.ts";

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
    if (folders.some((existing) => isSameFolder(existing.path, folder))) return content;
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
        return folder === undefined || !folders.some((removed) => isSameFolder(removed, folder));
    });
    return kept.length === stored.length ? content : setProperty(content, ["folders"], kept);
}

/** Upstream `getStoredWorkspaceFolder`: relative to the file whenever possible, with `/` on every platform. */
function storedFolderPath(baseDir: string, folder: string): string {
    return path.relative(baseDir, folder).split(path.sep).join("/") || ".";
}

/** By uri, as the parser tells duplicates apart. */
export function isSameFolder(a: string, b: string): boolean {
    return Uri.file(a).toString() === Uri.file(b).toString();
}

/** Raw entries of a file that {@link parseWorkspaceFile} has accepted. */
function storedFolders(content: string): readonly unknown[] {
    return (parseJsonc(content) as { readonly folders: readonly unknown[] }).folders;
}
