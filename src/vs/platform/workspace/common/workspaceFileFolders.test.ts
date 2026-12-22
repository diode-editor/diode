import { describe, expect, it } from "vitest";

import { WorkspaceFileError } from "./workspaceFile.ts";
import { addStoredFolder, removeStoredFolders } from "./workspaceFileFolders.ts";

const FILE = "/work/project/web.code-workspace";

const CONTENT = `// Shared by the team.
{
  "folders": [{ "path": "app", "name": "App" }, { "path": "../lib" }],
  // Two spaces everywhere.
  "settings": { "editor.tabSize": 2 }
}
`;

function foldersOf(content: string): unknown {
    return (JSON.parse(content) as { folders: unknown }).folders;
}

describe("addStoredFolder", () => {
    it("appends a relative path; comments, other keys and the indentation of the file stay", () => {
        expect(addStoredFolder(CONTENT, FILE, "/work/project/docs/api")).toBe(`// Shared by the team.
{
  "folders": [
    {
      "path": "app",
      "name": "App"
    },
    {
      "path": "../lib"
    },
    {
      "path": "docs/api"
    }
  ],
  // Two spaces everywhere.
  "settings": { "editor.tabSize": 2 }
}
`);
    });

    it("the file's own directory is `.`, a folder outside it goes through `..`", () => {
        const empty = '{ "folders": [] }';
        expect(foldersOf(addStoredFolder(empty, FILE, "/work/project"))).toEqual([{ path: "." }]);
        expect(foldersOf(addStoredFolder(empty, FILE, "/other/x"))).toEqual([{ path: "../../other/x" }]);
    });

    it("a folder already in the list, however it is written, leaves the text alone", () => {
        expect(addStoredFolder(CONTENT, FILE, "/work/lib")).toBe(CONTENT);
        const byUri = '{ "folders": [{ "uri": "file:///work/lib" }] }';
        expect(addStoredFolder(byUri, FILE, "/work/lib")).toBe(byUri);
    });
});

describe("removeStoredFolders", () => {
    it("drops every entry of the folder and keeps the rest as written, unusable entries too", () => {
        const content =
            '{ "folders": [{ "path": "a" }, { "name": 1 }, { "uri": "file:///work/project/a" }, { "path": "b", "x": 1 }] }';
        expect(foldersOf(removeStoredFolders(content, FILE, ["/work/project/a"]))).toEqual([
            { name: 1 },
            { path: "b", x: 1 },
        ]);
    });

    it("several at once, down to an empty list", () => {
        const content = '{ "folders": [{ "path": "a" }, { "path": "b" }] }';
        expect(foldersOf(removeStoredFolders(content, FILE, ["/work/project/b", "/work/project/a"]))).toEqual([]);
    });

    it("a folder that isn't in the list leaves the text alone", () => {
        expect(removeStoredFolders(CONTENT, FILE, ["/work/project/elsewhere"])).toBe(CONTENT);
    });
});

describe("a file that cannot be parsed is refused, not repaired", () => {
    it.each(['{ "folders": [{ "path": "a" } ', '{ "settings": {} }'])("%s", (content) => {
        expect(() => addStoredFolder(content, FILE, "/work/b")).toThrow(WorkspaceFileError);
        expect(() => removeStoredFolders(content, FILE, ["/work/project/a"])).toThrow(WorkspaceFileError);
    });
});
