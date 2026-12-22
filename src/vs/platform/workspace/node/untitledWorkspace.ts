import * as path from "node:path";

import { Uri } from "../../../base/common/uri.ts";
import { DiskFileSystemProvider } from "../../files/node/diskFileSystemProvider.ts";
import { type IWorkspaceFileContents, newUntitledWorkspaceFile, parseWorkspaceFile } from "../common/workspaceFile.ts";
import { createStoredWorkspace } from "../common/workspaceFileFolders.ts";

/** Upstream `createUntitledWorkspace`: `diode a b` starts in a workspace the user has not saved yet. */
export async function createUntitledWorkspace(
    untitledWorkspacesHome: string,
    folders: readonly string[],
): Promise<{ readonly file: string; readonly contents: IWorkspaceFileContents }> {
    const file = newUntitledWorkspaceFile(untitledWorkspacesHome);
    const content = createStoredWorkspace(
        file,
        folders.map((folder) => ({ path: folder, name: path.basename(folder) })),
        { absolute: true },
    );
    const files = new DiskFileSystemProvider();
    await files.mkdir(Uri.file(path.dirname(file)));
    // At once: a window starting meanwhile deletes untitled workspaces it cannot make out.
    await files.writeFile(Uri.file(file), new TextEncoder().encode(content), { atomic: true });
    return { file, contents: parseWorkspaceFile(content, file) };
}
