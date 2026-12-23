import type { Uri } from "../../../base/common/uri.ts";

/** The deepest of `folders` that contains `resource`; a folder contains itself (upstream `Workspace.getFolder`). */
export function findWorkspaceFolder<T extends { readonly uri: Uri }>(
    folders: readonly T[],
    resource: Uri,
): T | undefined {
    const resourcePath = withTrailingSlash(resource.path);
    let deepest: T | undefined;
    for (const folder of folders) {
        if (resource.scheme !== folder.uri.scheme) continue;
        if (!resourcePath.startsWith(withTrailingSlash(folder.uri.path))) continue;
        // Folders that contain one path nest, so the deepest is the longest.
        // Stryker disable next-line EqualityOperator: two folders of one length around one resource are the same folder, and a workspace has no duplicates
        if (deepest === undefined || folder.uri.path.length > deepest.uri.path.length) deepest = folder;
    }
    return deepest;
}

/** `/`-separated; `resource` is inside `folder` ({@link findWorkspaceFolder}), so its path starts with the folder's. */
export function relativePathInFolder(folder: { readonly uri: Uri }, resource: Uri): string {
    return resource.path.slice(folder.uri.path.length).replace(/^\//u, "");
}

/**
 * Compared with the slash, a folder contains itself but not a neighbor whose name only starts the same.
 * A Windows drive letter's case means nothing, and it differs in practice: `Uri.toString()` lowers it, so an
 * editor restored after a reload is `/d:/…` in a workspace opened as `/D:/…`.
 */
function withTrailingSlash(uriPath: string): string {
    const path = uriPath.replace(/^\/[A-Z]:/u, (drive) => drive.toLowerCase());
    return path.endsWith("/") ? path : `${path}/`;
}
