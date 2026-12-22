import type { IDisposable } from "../../../base/common/lifecycle.ts";
import type { Uri } from "../../../base/common/uri.ts";

/**
 * Addresses `workspaceStorage/<id>/`. For a `.code-workspace` workspace the id comes from the FILE
 * path, so two files over one folder are two projects. Callers pass the id, not a path: multi-root
 * will change one function, not the on-disk layout.
 */
export type WorkspaceId = string;

export interface IWorkspaceFolder {
    readonly uri: Uri;
    readonly name: string;
    /** Stable until the folder set changes. */
    readonly index: number;
}

export interface IWorkspace {
    /** `null` for an empty window. Upstream gives it an id too, we don't: no folder, no per-workspace store (`docs/TODO/MultiRoot.md`). */
    readonly id: WorkspaceId | null;
    /**
     * One in a folder window, any number (also none) in a `.code-workspace` one. Features that still work with a
     * single folder take the first explicitly via `folders.at(0)` (`docs/TODO/MultiRoot.md`).
     */
    readonly folders: readonly IWorkspaceFolder[];
    /** Present only for a window of a workspace file: `*.code-workspace`, or that of an untitled workspace. */
    readonly configuration?: Uri;
    /** The workspace is not saved by the user yet: its file is the editor's own, under `untitledWorkspacesHome`. */
    readonly isUntitled?: boolean;
}

export type WorkbenchState =
    | "empty"
    | "folder"
    /** Workspace settings are the file's `settings` block, and the folder's `.diode/settings.json` is the folder layer. */
    | "workspace";

/** No writer here: the owner sets the folder set via `WorkspaceContextServiceDIToken`, everyone else only reads. */
export interface IWorkspaceContextService {
    getWorkspace(): IWorkspace;

    getWorkbenchState(): WorkbenchState;

    /**
     * Matches by scheme and path prefix; the folder itself counts as "inside itself". Of nested folders the
     * deepest one, as in upstream.
     */
    getWorkspaceFolder(resource: Uri): IWorkspaceFolder | null;

    /** The listener is NOT called immediately. */
    onDidChangeWorkspaceFolders(listener: () => void): IDisposable;
}
