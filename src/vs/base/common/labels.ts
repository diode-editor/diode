import * as path from "node:path";

import { type Uri, UriUtils } from "./uri.ts";

/** Upstream `IRelativePathProvider`; `IWorkspaceContextService` matches structurally. */
export interface IRelativePathProvider {
    getWorkspace(): { readonly folders: readonly unknown[] };
    getWorkspaceFolder(resource: Uri): { readonly uri: Uri; readonly name: string } | null;
}

export interface IPathLabelParts {
    /** Only with several workspace folders. */
    readonly folderName?: string;
    /** From the workspace folder (`/` separators, `""` for the folder itself), absolute outside every folder. */
    readonly path: string;
}

/**
 * Upstream `getPathLabel` with `relative`: the path from the workspace folder of the resource (`/` separators, `""` for
 * the folder itself), absolute outside every folder. With several folders the name of the folder goes first:
 * `web • src/index.ts`, and only `web` for the folder itself.
 */
export function getPathLabel(resource: Uri, workspace: IRelativePathProvider): string {
    return formatPathLabel(getPathLabelParts(resource, workspace));
}

export function getPathLabelParts(resource: Uri, workspace: IRelativePathProvider): IPathLabelParts {
    const folder = workspace.getWorkspaceFolder(resource);
    if (folder === null) return { path: resource.fsPath };
    const relative = path.relative(folder.uri.fsPath, resource.fsPath).split(path.sep).join("/");
    return workspace.getWorkspace().folders.length <= 1
        ? { path: relative }
        : { folderName: folder.name, path: relative };
}

export const FOLDER_NAME_SEPARATOR = " • ";

export function formatPathLabel({ folderName, path }: IPathLabelParts): string {
    if (folderName === undefined) return path;
    return path === "" ? folderName : `${folderName}${FOLDER_NAME_SEPARATOR}${path}`;
}

/** The description of a file's row: {@link getPathLabel} of the directory the file is in. */
export function getDirectoryLabel(resource: Uri, workspace: IRelativePathProvider): string {
    return getPathLabel(UriUtils.dirname(resource), workspace);
}
