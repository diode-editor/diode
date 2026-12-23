import { describe, expect, it, vi } from "vitest";

import { Uri } from "../../../base/common/uri.ts";

import { WorkspaceContextService } from "./workspaceContextService.ts";
import { computeWorkspaceId } from "./workspaceId.ts";

describe("WorkspaceContextService", () => {
    describe("empty window", () => {
        it("no folders, no identity, state empty", () => {
            const service = new WorkspaceContextService();
            expect(service.getWorkspace()).toEqual({ id: null, folders: [] });
            expect(service.getWorkbenchState()).toBe("empty");
        });

        it("getWorkspaceFolder returns null for any file", () => {
            expect(new WorkspaceContextService().getWorkspaceFolder(Uri.file("/any/file.ts"))).toBeNull();
        });
    });

    describe("setWorkspaceFolder", () => {
        it("sets exactly one folder with uri, basename as name and index 0", () => {
            const service = new WorkspaceContextService();
            service.setWorkspaceFolder("/work/my project");

            const { folders } = service.getWorkspace();
            expect(folders.length).toBe(1);
            expect(folders[0]?.name).toBe("my project");
            expect(folders[0]?.index).toBe(0);
            // A Uri, not a bare path: the space must become percent-encoded.
            expect(folders[0]?.uri.toString()).toBe("file:///work/my%20project");
            expect(folders[0]?.uri.fsPath).toBe("/work/my project");
        });

        it("switches the window state to folder", () => {
            const service = new WorkspaceContextService();
            service.setWorkspaceFolder("/work/project");
            expect(service.getWorkbenchState()).toBe("folder");
        });

        it("identity is computeWorkspaceId of the same folder, and the call returns it", () => {
            const service = new WorkspaceContextService();
            const returned = service.setWorkspaceFolder("/work/project");
            expect(returned).toBe(computeWorkspaceId("/work/project"));
            expect(service.getWorkspace().id).toBe(returned);
        });

        // The path is resolved to absolute ONCE: both the folder and the id must come
        // from the same path, otherwise `diode .` and `diode /abs` would diverge.
        it("resolves a relative path in both the folder and the identity", () => {
            const service = new WorkspaceContextService();
            const id = service.setWorkspaceFolder("sub/dir");
            expect(service.getWorkspace().folders[0]?.uri.fsPath).toBe(`${process.cwd()}/sub/dir`);
            expect(id).toBe(computeWorkspaceId(`${process.cwd()}/sub/dir`));
        });

        it("a repeated call replaces the folder instead of adding a second one", () => {
            const service = new WorkspaceContextService();
            service.setWorkspaceFolder("/work/first");
            service.setWorkspaceFolder("/work/second");

            const { folders, id } = service.getWorkspace();
            expect(folders.map((f) => f.name)).toEqual(["second"]);
            expect(id).toBe(computeWorkspaceId("/work/second"));
        });
    });

    describe("setWorkspaceFile", () => {
        const REPO = { folders: [{ path: "/repo", name: "repo" }] };

        it("folder comes from the file, state is workspace, the file is in configuration", () => {
            const service = new WorkspaceContextService();
            service.setWorkspaceFile("/repo/web.code-workspace", REPO);

            const workspace = service.getWorkspace();
            expect(service.getWorkbenchState()).toBe("workspace");
            expect(workspace.configuration?.fsPath).toBe("/repo/web.code-workspace");
            expect(workspace.folders.map((f) => [f.uri.fsPath, f.name, f.index])).toEqual([["/repo", "repo", 0]]);
        });

        it("several folders keep the file's order and names, the index is their position", () => {
            const service = new WorkspaceContextService();
            service.setWorkspaceFile("/repo/web.code-workspace", {
                folders: [
                    { path: "/repo/web", name: "Web" },
                    { path: "/lib", name: "lib" },
                ],
            });
            expect(service.getWorkspace().folders.map((f) => [f.uri.fsPath, f.name, f.index])).toEqual([
                ["/repo/web", "Web", 0],
                ["/lib", "lib", 1],
            ]);
        });

        // Upstream: a configuration makes the window a workspace, whatever the folders.
        it("without folders the window is still a workspace, not an empty one", () => {
            const service = new WorkspaceContextService();
            const id = service.setWorkspaceFile("/repo/web.code-workspace", { folders: [] });
            expect(service.getWorkbenchState()).toBe("workspace");
            expect(service.getWorkspace()).toMatchObject({ id, folders: [] });
            expect(service.getWorkspaceFolder(Uri.file("/repo/a.ts"))).toBeNull();
        });

        // This is why workspace files exist: two files over one directory have
        // their own tabs and layout, and both differ from the folder itself.
        it("identity comes from the file path: two files over one folder plus the folder itself are three projects", () => {
            const service = new WorkspaceContextService();
            const web = service.setWorkspaceFile("/repo/web.code-workspace", REPO);
            expect(web).toBe(computeWorkspaceId("/repo/web.code-workspace"));
            expect(service.getWorkspace().id).toBe(web);

            const backend = service.setWorkspaceFile("/repo/backend.code-workspace", REPO);
            const folder = service.setWorkspaceFolder("/repo");
            expect(new Set([web, backend, folder]).size).toBe(3);
        });

        it("is untitled only with a file of its own directory under the untitled home", () => {
            const service = new WorkspaceContextService("/data/Workspaces");
            const isUntitled = (file: string): boolean | undefined => {
                service.setWorkspaceFile(file, REPO);
                return service.getWorkspace().isUntitled;
            };
            expect(isUntitled("/data/Workspaces/17/workspace.json")).toBe(true);
            // Saved by the user, even if right there.
            expect(isUntitled("/data/Workspaces/17/web.code-workspace")).toBe(false);
            expect(isUntitled("/data/Workspaces/workspace.json")).toBe(false);
            expect(isUntitled("/repo/17/workspace.json")).toBe(false);
        });

        it("resolves a relative file path", () => {
            const service = new WorkspaceContextService();
            const id = service.setWorkspaceFile("ws/web.code-workspace", REPO);
            expect(service.getWorkspace().configuration?.fsPath).toBe(`${process.cwd()}/ws/web.code-workspace`);
            expect(id).toBe(computeWorkspaceId(`${process.cwd()}/ws/web.code-workspace`));
        });

        it("notifies subscribers, and a later Open Folder restores the folder state", () => {
            const service = new WorkspaceContextService();
            const listener = vi.fn();
            service.onDidChangeWorkspaceFolders(listener);

            service.setWorkspaceFile("/repo/web.code-workspace", REPO);
            expect(listener).toHaveBeenCalledTimes(1);

            service.setWorkspaceFolder("/repo");
            expect(service.getWorkbenchState()).toBe("folder");
            expect(service.getWorkspace().configuration).toBeUndefined();
        });
    });

    it.each([
        ["a folder", (service: WorkspaceContextService) => service.setWorkspaceFolder("/repo")],
        [
            "a workspace file",
            (service: WorkspaceContextService) => service.setWorkspaceFile("/repo/w.code-workspace", { folders: [] }),
        ],
    ])("closeWorkspace after %s: the listener already sees the empty window", (_what, open) => {
        const service = new WorkspaceContextService();
        open(service);
        const seen: unknown[] = [];
        service.onDidChangeWorkspaceFolders(() => seen.push([service.getWorkbenchState(), service.getWorkspace()]));

        service.closeWorkspace();
        expect(seen).toEqual([["empty", { id: null, folders: [] }]]);
    });

    describe("getWorkspaceFolder", () => {
        function opened(): WorkspaceContextService {
            const service = new WorkspaceContextService();
            service.setWorkspaceFolder("/work/project");
            return service;
        }

        it("a file inside the folder maps to that folder", () => {
            expect(opened().getWorkspaceFolder(Uri.file("/work/project/src/x.ts"))?.name).toBe("project");
        });

        it("the folder itself counts as inside itself", () => {
            expect(opened().getWorkspaceFolder(Uri.file("/work/project"))?.name).toBe("project");
        });

        // Match on a segment boundary, not a string prefix: otherwise the sibling
        // `/work/project-old` would land in the same workspace.
        it("a sibling sharing a name prefix gives null", () => {
            expect(opened().getWorkspaceFolder(Uri.file("/work/project-old/x.ts"))).toBeNull();
        });

        it("a file outside the folder gives null", () => {
            expect(opened().getWorkspaceFolder(Uri.file("/elsewhere/x.ts"))).toBeNull();
        });

        // An extension resource (`jdt:`, `git:`) doesn't belong to an on-disk folder,
        // even if its path matches textually.
        it("a different scheme gives null even with a matching path", () => {
            expect(opened().getWorkspaceFolder(Uri.parse("git:/work/project/src/x.ts"))).toBeNull();
        });

        // An editor restored after a reload comes from `Uri.toString()`, which lowers the drive letter.
        it("a drive letter matches in either case", () => {
            const upper = new WorkspaceContextService();
            upper.setWorkspaceFolder("/D:/work");
            expect(upper.getWorkspaceFolder(Uri.file("/d:/work/x.ts"))?.name).toBe("work");
            const lower = new WorkspaceContextService();
            lower.setWorkspaceFolder("/d:/work");
            expect(lower.getWorkspaceFolder(Uri.file("/D:/work/x.ts"))?.name).toBe("work");
        });

        it("only the drive letter is case-insensitive", () => {
            const service = new WorkspaceContextService();
            service.setWorkspaceFolder("/D:/work");
            expect(service.getWorkspaceFolder(Uri.file("/d:/Work/x.ts"))).toBeNull();
            const nested = new WorkspaceContextService();
            nested.setWorkspaceFolder("/work/D:/project");
            expect(nested.getWorkspaceFolder(Uri.file("/work/d:/project/x.ts"))).toBeNull();
        });

        it.each([
            ["outer first", ["/work", "/work/project"]],
            ["inner first", ["/work/project", "/work"]],
        ])("of nested folders the deepest one wins: %s", (_order, paths) => {
            const service = new WorkspaceContextService();
            service.setWorkspaceFile("/w.code-workspace", { folders: paths.map((p) => ({ path: p, name: p })) });
            expect(service.getWorkspaceFolder(Uri.file("/work/project/x.ts"))?.name).toBe("/work/project");
            expect(service.getWorkspaceFolder(Uri.file("/work/project"))?.name).toBe("/work/project");
            expect(service.getWorkspaceFolder(Uri.file("/work/project-old/x.ts"))?.name).toBe("/work");
        });

        // The FS root is the only folder whose path itself ends with `/`:
        // appending a separator would give `//` and drop everything from the workspace.
        it("the root folder `/` contains any file", () => {
            const service = new WorkspaceContextService();
            service.setWorkspaceFolder("/");
            expect(service.getWorkspaceFolder(Uri.file("/etc/hosts"))?.index).toBe(0);
            expect(service.getWorkspaceFolder(Uri.file("/"))?.index).toBe(0);
        });
    });

    describe("onDidChangeWorkspaceFolders", () => {
        it("fires when the folder set changes", () => {
            const service = new WorkspaceContextService();
            const listener = vi.fn();
            service.onDidChangeWorkspaceFolders(listener);

            service.setWorkspaceFolder("/work/project");
            expect(listener).toHaveBeenCalledTimes(1);
            service.setWorkspaceFolder("/work/other");
            expect(listener).toHaveBeenCalledTimes(2);
        });

        // The subscriber must ALREADY see the new state: `workspaceContains:`
        // extension activation hangs off this event.
        it("the folder is already new when the listener runs", () => {
            const service = new WorkspaceContextService();
            const seen: (string | undefined)[] = [];
            service.onDidChangeWorkspaceFolders(() => {
                seen.push(service.getWorkspace().folders.at(0)?.name);
            });

            service.setWorkspaceFolder("/work/project");
            expect(seen).toEqual(["project"]);
        });

        it("is not called immediately on subscribe", () => {
            const service = new WorkspaceContextService();
            service.setWorkspaceFolder("/work/project");

            const listener = vi.fn();
            service.onDidChangeWorkspaceFolders(listener);
            expect(listener).not.toHaveBeenCalled();
        });

        it("dispose unsubscribes", () => {
            const service = new WorkspaceContextService();
            const listener = vi.fn();
            service.onDidChangeWorkspaceFolders(listener).dispose();

            service.setWorkspaceFolder("/work/project");
            expect(listener).not.toHaveBeenCalled();
        });

        // Listeners are iterated over a copy of the set: unsubscribing from inside a handler
        // (as a one-shot subscriber does) must not skip the next one.
        it("unsubscribing from inside a handler does not drop sibling listeners", () => {
            const service = new WorkspaceContextService();
            const second = vi.fn();
            const first = vi.fn(() => {
                subscription.dispose();
            });
            const subscription = service.onDidChangeWorkspaceFolders(first);
            service.onDidChangeWorkspaceFolders(second);

            service.setWorkspaceFolder("/work/project");
            expect(first).toHaveBeenCalledTimes(1);
            expect(second).toHaveBeenCalledTimes(1);
        });
    });
});
