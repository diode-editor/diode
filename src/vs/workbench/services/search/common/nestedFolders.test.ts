import { describe, expect, it } from "vitest";

import { WorkspaceContextService } from "../../../../platform/workspace/common/workspaceContextService.ts";

import { nestedFolderGlobs } from "./nestedFolders.ts";

function globs(...paths: string[]): string[][] {
    const workspace = new WorkspaceContextService();
    workspace.setWorkspaceFile("/w.code-workspace", { folders: paths.map((path) => ({ path, name: path })) });
    const { folders } = workspace.getWorkspace();
    return folders.map((folder) => nestedFolderGlobs(folder, folders));
}

describe("nestedFolderGlobs", () => {
    it("the folders inside a folder, relative to it; not the folder itself nor its neighbours", () => {
        expect(globs("/web", "/web/packages/ui", "/web-old")).toEqual([["packages/ui"], [], []]);
    });

    it("the root of the file system holds every folder", () => {
        expect(globs("/", "/srv/web/ui")).toEqual([["srv/web/ui"], []]);
    });
});
