import type { Uri } from "../../../base/common/uri.ts";

/** The deepest of `folders` that contains `resource`; a folder contains itself (upstream `Workspace.getFolder`). */
export function findWorkspaceFolder<T extends { readonly uri: Uri }>(
    folders: readonly T[],
    resource: Uri,
): T | undefined {
    const resourcePath = withLowerCaseDrive(resource.path);
    let deepest: T | undefined;
    for (const folder of folders) {
        if (resource.scheme !== folder.uri.scheme) continue;
        const base = withLowerCaseDrive(folder.uri.path);
        const prefix = base.endsWith("/") ? base : `${base}/`;
        if (resourcePath !== base && !resourcePath.startsWith(prefix)) continue;
        // Folders that contain one path nest, so the deepest is the longest.
        // Stryker disable next-line EqualityOperator: two folders of one length around one resource are the same folder, and a workspace has no duplicates
        if (deepest === undefined || folder.uri.path.length > deepest.uri.path.length) deepest = folder;
    }
    return deepest;
}

/**
 * A Windows drive letter's case means nothing, and it differs in practice: `Uri.toString()` lowers it, so an
 * editor restored after a reload is `/d:/…` in a workspace opened as `/D:/…`.
 */
function withLowerCaseDrive(uriPath: string): string {
    return uriPath.replace(/^\/[A-Z]:/u, (drive) => drive.toLowerCase());
}
