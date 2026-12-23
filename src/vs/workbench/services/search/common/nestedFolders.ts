import type { IWorkspaceFolder } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { findWorkspaceFolder, relativePathInFolder } from "../../../../platform/workspace/common/workspaceFolder.ts";

import { escapeRgGlob } from "./ripgrepArgs.ts";

export function isNestedFolder(folder: IWorkspaceFolder, outer: IWorkspaceFolder): boolean {
    return folder !== outer && findWorkspaceFolder([outer], folder.uri) !== undefined;
}

/** Excludes for the walk or search of `outer`: a nested folder is handled on its own, with its settings, so its files come once. */
export function nestedFolderGlobs(outer: IWorkspaceFolder, folders: readonly IWorkspaceFolder[]): string[] {
    return folders
        .filter((folder) => isNestedFolder(folder, outer))
        .map((folder) => escapeRgGlob(relativePathInFolder(outer, folder.uri)));
}
