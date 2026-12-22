import * as fs from "node:fs";
import * as path from "node:path";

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
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    // At once: a window starting meanwhile deletes untitled workspaces it cannot make out.
    await fs.promises.writeFile(`${file}.tmp`, content);
    await fs.promises.rename(`${file}.tmp`, file);
    return { file, contents: parseWorkspaceFile(content, file) };
}
