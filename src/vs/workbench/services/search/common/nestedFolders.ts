import type { IWorkspaceFolder } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { findWorkspaceFolder, relativePathInFolder } from "../../../../platform/workspace/common/workspaceFolder.ts";

import { escapeRgGlob } from "./ripgrepArgs.ts";

/** Excludes for the walk of `outer`: a nested folder is walked on its own, with its settings, so its files come once. */
export function nestedFolderGlobs(outer: IWorkspaceFolder, folders: readonly IWorkspaceFolder[]): string[] {
    return folders
        .filter((folder) => folder !== outer && findWorkspaceFolder([outer], folder.uri) !== undefined)
        .map((folder) => escapeRgGlob(relativePathInFolder(outer, folder.uri)));
}
