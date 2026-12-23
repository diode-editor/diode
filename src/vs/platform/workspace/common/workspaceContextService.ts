import * as path from "node:path";

import { Emitter } from "../../../base/common/event.ts";
import { Uri } from "../../../base/common/uri.ts";
import { token } from "../../instantiation/common/diContainer.ts";

import type {
    IWorkspace,
    IWorkspaceContextService,
    IWorkspaceFolder,
    WorkbenchState,
    WorkspaceId,
} from "./iWorkspaceContextService.ts";
import { isUntitledWorkspaceFile, type IWorkspaceFileContents } from "./workspaceFile.ts";
import { findWorkspaceFolder } from "./workspaceFolder.ts";
import { computeWorkspaceId } from "./workspaceId.ts";

/** Token for the owner of the folder set; readers use `IWorkspaceContextServiceDIToken`, an interface without a writer. */
export const WorkspaceContextServiceDIToken = token<WorkspaceContextService>("WorkspaceContextServiceOwner");

const EMPTY_WORKSPACE: IWorkspace = { id: null, folders: [] };

export class WorkspaceContextService implements IWorkspaceContextService {
    private workspace: IWorkspace = EMPTY_WORKSPACE;
    private readonly onDidChangeWorkspaceFoldersEmitter = new Emitter<void>();
    public readonly onDidChangeWorkspaceFolders = this.onDidChangeWorkspaceFoldersEmitter.event;

    /** @param untitledWorkspacesHome without it no workspace counts as untitled */
    public constructor(private readonly untitledWorkspacesHome?: string) {}

    public getWorkspace(): IWorkspace {
        return this.workspace;
    }

    public getWorkbenchState(): WorkbenchState {
        if (this.workspace.configuration !== undefined) return "workspace";
        return this.workspace.folders.length === 0 ? "empty" : "folder";
    }

    public getWorkspaceFolder(resource: Uri): IWorkspaceFolder | null {
        return findWorkspaceFolder(this.workspace.folders, resource) ?? null;
    }

    /**
     * Opens a folder as the workspace and notifies subscribers. Called by the sole
     * owner, `WorkbenchComponent.setWorkspaceFolder`: from the `main.ts` bootstrap
     * and from the Open Folder command.
     *
     * Returns the {@link WorkspaceId} of the opened workspace, the same as
     * `getWorkspace().id` but without `null`: the owner needs it right away to
     * open per-workspace stores and has no reason to check for empty.
     *
     * The path is lifted into a `Uri` here: this is the "one point per layer" with
     * `path.resolve` right before `Uri.file` (docs/ARCHITECTURE.md);
     * the identity is computed from the same absolute path.
     */
    public setWorkspaceFolder(folderPath: string): WorkspaceId {
        const resolved = path.resolve(folderPath);
        const id = computeWorkspaceId(resolved);
        this.workspace = {
            id,
            folders: [{ uri: Uri.file(resolved), name: path.basename(resolved), index: 0 }],
        };
        this.onDidChangeWorkspaceFoldersEmitter.fire();
        return id;
    }

    /**
     * Opens a workspace from a `.code-workspace` file (already parsed by
     * `parseWorkspaceFile`: absolute paths, no duplicates) and notifies subscribers. The identity comes
     * from the FILE path, not the folders: two files over one directory are two projects with their own
     * stores, and both differ from the same folder opened directly.
     */
    public setWorkspaceFile(filePath: string, contents: IWorkspaceFileContents): WorkspaceId {
        const resolvedFile = path.resolve(filePath);
        const id = computeWorkspaceId(resolvedFile);
        this.workspace = {
            id,
            folders: contents.folders.map((folder, index) => ({
                uri: Uri.file(folder.path),
                name: folder.name,
                index,
            })),
            configuration: Uri.file(resolvedFile),
            isUntitled: isUntitledWorkspaceFile(resolvedFile, this.untitledWorkspacesHome),
        };
        this.onDidChangeWorkspaceFoldersEmitter.fire();
        return id;
    }

    /** Back to the empty window. */
    public closeWorkspace(): void {
        this.workspace = EMPTY_WORKSPACE;
        this.onDidChangeWorkspaceFoldersEmitter.fire();
    }
}
