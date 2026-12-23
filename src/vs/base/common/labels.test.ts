import { describe, expect, it } from "vitest";

import { WorkspaceContextService } from "../../platform/workspace/common/workspaceContextService.ts";

import { getDirectoryLabel, getPathLabel } from "./labels.ts";
import { Uri } from "./uri.ts";

function workspace(...folders: [path: string, name: string][]): WorkspaceContextService {
    const service = new WorkspaceContextService();
    service.setWorkspaceFile("/w.code-workspace", {
        folders: folders.map(([path, name]) => ({ path, name })),
    });
    return service;
}

const single = workspace(["/work/web", "web"]);
const several = workspace(["/work/web", "Front"], ["/work/web/packages/ui", "ui"], ["/work/api", "api"]);

const pathLabel = (path: string, of: WorkspaceContextService): string => getPathLabel(Uri.file(path), of);
const directoryLabel = (path: string, of: WorkspaceContextService): string => getDirectoryLabel(Uri.file(path), of);

describe("getPathLabel", () => {
    it("one folder: relative to it, without its name; the folder itself is empty", () => {
        expect(pathLabel("/work/web/src/index.ts", single)).toBe("src/index.ts");
        expect(pathLabel("/work/web", single)).toBe("");
    });

    it("several folders: the name of the folder goes first; the folder itself is only the name", () => {
        expect(pathLabel("/work/web/src/index.ts", several)).toBe("Front • src/index.ts");
        expect(pathLabel("/work/api/src/index.ts", several)).toBe("api • src/index.ts");
        expect(pathLabel("/work/web", several)).toBe("Front");
    });

    it("nested folders: the deepest one names the resource", () => {
        expect(pathLabel("/work/web/packages/ui/button.ts", several)).toBe("ui • button.ts");
        expect(pathLabel("/work/web/packages/ui", several)).toBe("ui");
        expect(pathLabel("/work/web/packages/core.ts", several)).toBe("Front • packages/core.ts");
    });

    it("outside every folder, and without folders: absolute", () => {
        for (const of of [single, several, new WorkspaceContextService()]) {
            expect(pathLabel("/work/web-old/index.ts", of)).toBe(Uri.file("/work/web-old/index.ts").fsPath);
        }
    });
});

describe("getDirectoryLabel", () => {
    it("the directory of a file, by the same rules", () => {
        expect(directoryLabel("/work/web/src/index.ts", single)).toBe("src");
        expect(directoryLabel("/work/web/index.ts", single)).toBe("");
        expect(directoryLabel("/work/web/src/index.ts", several)).toBe("Front • src");
        expect(directoryLabel("/work/web/index.ts", several)).toBe("Front");
        expect(directoryLabel("/etc/hosts", several)).toBe(Uri.file("/etc").fsPath);
    });

    it("a folder is described by where it lies, not by itself", () => {
        expect(directoryLabel("/work/web/packages/ui", several)).toBe("Front • packages");
        expect(directoryLabel("/work/api", several)).toBe(Uri.file("/work").fsPath);
    });
});
