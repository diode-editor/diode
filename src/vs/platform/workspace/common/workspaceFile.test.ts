import { describe, expect, it } from "vitest";

import { Uri } from "../../../base/common/uri.ts";

import {
    hasWorkspaceFileExtension,
    isStoredWorkspace,
    isUntitledWorkspaceFile,
    loadWorkspaceFile,
    newUntitledWorkspaceFile,
    parseWorkspaceFile,
    WorkspaceFileError,
    workspaceFileLabel,
} from "./workspaceFile.ts";

const FILE = "/repo/web.code-workspace";

function parse(content: unknown): ReturnType<typeof parseWorkspaceFile> {
    return parseWorkspaceFile(typeof content === "string" ? content : JSON.stringify(content), FILE);
}

function failure(content: unknown): string {
    try {
        parse(content);
    } catch (err) {
        expect(err).toBeInstanceOf(WorkspaceFileError);
        return (err as Error).message;
    }
    throw new Error("parse did not fail");
}

/** The folders as `[path, name]`. */
function folders(entries: unknown): [string, string][] {
    return parse({ folders: entries }).folders.map((folder) => [folder.path, folder.name]);
}

describe("isUntitledWorkspaceFile", () => {
    it("workspace.json of a folder right in the home; without a home no file is untitled", () => {
        expect(isUntitledWorkspaceFile("/data/17/workspace.json", "/data")).toBe(true);
        expect(isUntitledWorkspaceFile("/data/17/other.json", "/data")).toBe(false);
        expect(isUntitledWorkspaceFile("/data/workspace.json", "/data")).toBe(false);
        expect(isUntitledWorkspaceFile("/17/workspace.json", undefined)).toBe(false);
    });
});

describe("newUntitledWorkspaceFile", () => {
    it("is an untitled workspace of the home, spelled as its uri gives it back: Reload Window finds the same state", () => {
        const file = newUntitledWorkspaceFile("/C:/data/Workspaces");

        expect(Uri.file(file).fsPath).toBe(file);
        expect(isUntitledWorkspaceFile(file, "/C:/data/Workspaces")).toBe(true);
    });
});

describe("isStoredWorkspace", () => {
    it.each([
        ['{ "folders": [] }', true],
        ['{ "folders": [{ "path": "a" ', true],
        ["{}", false],
        ['{ "folders": {} }', false],
        ["", false],
        ["not json", false],
    ])("%s: %s", (content, expected) => {
        expect(isStoredWorkspace(content)).toBe(expected);
    });
});

describe("parseWorkspaceFile", () => {
    // Workspace files sit at the monorepo root and point into it, so a path
    // resolves against the FILE's directory, not the process cwd.
    it("a relative path is resolved against the file's directory, an absolute one is normalized", () => {
        expect(folders([{ path: "." }, { path: "packages/web" }, { path: "../other" }, { path: "/abs/dir/" }])).toEqual(
            [
                ["/repo", "repo"],
                ["/repo/packages/web", "web"],
                ["/other", "other"],
                ["/abs/dir", "dir"],
            ],
        );
    });

    it("a folder can be given as a file uri, as upstream allows", () => {
        expect(folders([{ uri: "file:///abs/my%20dir" }])).toEqual([["/abs/my dir", "my dir"]]);
    });

    it("path wins over uri, an empty path too", () => {
        expect(folders([{ path: "a", uri: "file:///b" }])).toEqual([["/repo/a", "a"]]);
        expect(folders([{ path: "", uri: "file:///b" }])).toEqual([]);
    });

    it("a folder's name is its display name; an empty one means no name", () => {
        expect(folders([{ path: "a", name: "Web" }])).toEqual([["/repo/a", "Web"]]);
        expect(folders([{ path: "a", name: "" }])).toEqual([["/repo/a", "a"]]);
    });

    it("of duplicates the first stays, however the path is spelled", () => {
        expect(
            folders([
                { path: "a", name: "First" },
                { path: "b" },
                { path: "./b/../a", name: "Second" },
                { uri: "file:///repo/a" },
            ]),
        ).toEqual([
            ["/repo/a", "First"],
            ["/repo/b", "b"],
        ]);
    });

    it("a drive letter's case doesn't make another folder", () => {
        expect(folders([{ path: "/D:/work" }, { path: "/d:/work" }])).toEqual([["/D:/work", "work"]]);
    });

    it("invalid entries are skipped, the rest open", () => {
        expect(
            folders([
                {},
                { path: "" },
                { uri: "vscode-remote://host/dir" },
                { uri: 1 },
                { path: "named", name: 1 },
                "..",
                null,
                { path: "a" },
            ]),
        ).toEqual([["/repo/a", "a"]]);
    });

    it("an empty list is a workspace without folders", () => {
        expect(folders([])).toEqual([]);
    });

    it("JSONC: comments and a trailing comma", () => {
        const text = `{
            // monorepo folder
            "folders": [{ "path": "." },],
            "settings": { "editor.tabSize": 2, },
        }`;
        expect(parse(text)).toEqual({ folders: [{ path: "/repo", name: "repo" }] });
    });

    it("broken JSON is rejected with the file path and error location", () => {
        expect(failure('{ "folders": [ }')).toMatch(
            /^Invalid workspace file \/repo\/web\.code-workspace: \w+ at offset \d+$/,
        );
    });

    it("no folders list is rejected", () => {
        const expected = "Workspace file /repo/web.code-workspace has no folders";
        expect(failure({})).toBe(expected);
        expect(failure({ folders: "." })).toBe(expected);
        expect(failure("[]")).toBe(expected);
        expect(failure("null")).toBe(expected);
        expect(failure("1")).toBe(expected);
    });
});

describe("loadWorkspaceFile", () => {
    function reader(files: Record<string, string>): (filePath: string) => Promise<string> {
        return (filePath) =>
            filePath in files ? Promise.resolve(files[filePath]) : Promise.reject(new Error("ENOENT"));
    }

    it("reads and parses the file", async () => {
        const files = { [FILE]: '{ "folders": [{ "path": "." }, { "path": "b" }] }' };
        await expect(loadWorkspaceFile(FILE, reader(files))).resolves.toEqual({
            folders: [
                { path: "/repo", name: "repo" },
                { path: "/repo/b", name: "b" },
            ],
        });
    });

    it("missing file is rejected with its path", async () => {
        await expect(loadWorkspaceFile(FILE, reader({}))).rejects.toThrow(
            new WorkspaceFileError("Workspace file does not exist or cannot be read: /repo/web.code-workspace"),
        );
    });

    it("a parse failure is passed through as is", async () => {
        await expect(loadWorkspaceFile(FILE, reader({ [FILE]: "{}" }))).rejects.toBeInstanceOf(WorkspaceFileError);
    });
});

describe("hasWorkspaceFileExtension", () => {
    it("recognizes a workspace file by its extension", () => {
        expect(hasWorkspaceFileExtension("/repo/web.code-workspace")).toBe(true);
        expect(hasWorkspaceFileExtension("web.code-workspace")).toBe(true);
        expect(hasWorkspaceFileExtension("/repo/web.json")).toBe(false);
        expect(hasWorkspaceFileExtension("/repo/code-workspace")).toBe(false);
        expect(hasWorkspaceFileExtension("/repo/web.code-workspace.bak")).toBe(false);
    });
});

describe("workspaceFileLabel", () => {
    it("base name without the extension", () => {
        expect(workspaceFileLabel("/repo/web.code-workspace")).toBe("web");
        expect(workspaceFileLabel("/repo/my.app.code-workspace")).toBe("my.app");
    });
});
