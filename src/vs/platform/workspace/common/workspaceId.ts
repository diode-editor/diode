import * as crypto from "node:crypto";
import * as path from "node:path";

import type { WorkspaceId } from "./iWorkspaceContextService.ts";

/** A store id, not a workspace id (upstream's `UNKNOWN_EMPTY_WINDOW_WORKSPACE`): an empty window's `IWorkspace.id` is still `null`. */
export const EMPTY_WINDOW_WORKSPACE_ID: WorkspaceId = "empty-window";

/**
 * `sha256` of the absolute path: a format already on users' disks; changing the formula means migrating directories.
 * `Uri.fsPath` lowers a drive letter, the system gives it upper-case: both are one workspace.
 */
export function computeWorkspaceId(workspacePath: string): WorkspaceId {
    const absolute = path.resolve(workspacePath.replace(/^[a-z]:/, (drive) => drive.toUpperCase()));
    return crypto.createHash("sha256").update(absolute).digest("hex");
}

/**
 * Takes an **id**, not a folder path: store addressing must not know what the
 * identity is derived from (`docs/TODO/MultiRoot.md`, M8).
 */
export function resolveWorkspaceStorageDir(workspaceStorageDir: string, workspaceId: WorkspaceId): string {
    return path.join(workspaceStorageDir, workspaceId);
}
