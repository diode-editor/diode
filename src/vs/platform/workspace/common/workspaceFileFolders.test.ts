import * as path from "node:path";

import { describe, expect, it } from "vitest";

import { WorkspaceFileError } from "./workspaceFile.ts";
import { createStoredWorkspace, relocateStoredFolders, updateStoredFolders } from "./workspaceFileFolders.ts";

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

/** As Add Folder: last, under its own name. */
function addStoredFolder(content: string, filePath: string, folder: string): string {
    return updateStoredFolders(content, filePath, { add: [{ path: folder, name: path.basename(folder) }] });
}

describe("updateStoredFolders: add", () => {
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

describe("updateStoredFolders: remove", () => {
    it("drops every entry of the folder and keeps the rest as written, unusable entries too", () => {
        const content =
            '{ "folders": [{ "path": "a" }, { "name": 1 }, { "uri": "file:///work/project/a" }, { "path": "b", "x": 1 }] }';
        expect(foldersOf(updateStoredFolders(content, FILE, { remove: ["/work/project/a"] }))).toEqual([
            { name: 1 },
            { path: "b", x: 1 },
        ]);
    });

    it("several at once, down to an empty list", () => {
        const content = '{ "folders": [{ "path": "a" }, { "path": "b" }] }';
        expect(
            foldersOf(updateStoredFolders(content, FILE, { remove: ["/work/project/b", "/work/project/a"] })),
        ).toEqual([]);
    });

    it("a folder that isn't in the list leaves the text alone", () => {
        expect(updateStoredFolders(CONTENT, FILE, { remove: ["/work/project/elsewhere"] })).toBe(CONTENT);
    });
});

describe("updateStoredFolders: at an index", () => {
    const folder = (name: string, label = name) => ({ path: `/work/project/${name}`, name: label });
    const content = '{ "folders": [{ "path": "a" }, { "name": 1 }, { "path": "b" }, { "path": "c" }] }';

    it("before the folder that has the index now; an unusable entry has none", () => {
        expect(foldersOf(updateStoredFolders(content, FILE, { add: [folder("x"), folder("y")], index: 1 }))).toEqual([
            { path: "a" },
            { name: 1 },
            { path: "x" },
            { path: "y" },
            { path: "b" },
            { path: "c" },
        ]);
        expect(foldersOf(updateStoredFolders(content, FILE, { add: [folder("x")], index: 3 }))).toEqual([
            { path: "a" },
            { name: 1 },
            { path: "b" },
            { path: "c" },
            { path: "x" },
        ]);
    });

    it("the index counts the folders left after the removal", () => {
        const update = { remove: ["/work/project/a", "/work/project/b"], add: [folder("x", "X")], index: 0 };
        expect(foldersOf(updateStoredFolders(content, FILE, update))).toEqual([
            { name: 1 },
            { name: "X", path: "x" },
            { path: "c" },
        ]);
    });

    it("a folder removed and added at once moves and takes the new name; one that stays is not doubled", () => {
        const update = { remove: ["/work/project/a"], add: [folder("a", "Front"), folder("b", "B")], index: 2 };
        expect(foldersOf(updateStoredFolders(content, FILE, update))).toEqual([
            { name: 1 },
            { path: "b" },
            { path: "c" },
            { name: "Front", path: "a" },
        ]);
    });
});

describe("createStoredWorkspace", () => {
    const folders = [
        { path: "/work/project/app", name: "app" },
        { path: "/work/lib", name: "Library" },
    ];

    it("relative paths, a name only where it differs from the folder's own, tab-indented", () => {
        expect(createStoredWorkspace(FILE, folders)).toBe(
            '{\n\t"folders": [\n\t\t{\n\t\t\t"path": "app"\n\t\t},\n\t\t{\n\t\t\t"name": "Library",\n\t\t\t"path": "../lib"\n\t\t}\n\t]\n}',
        );
    });

    it("absolute paths and settings of an untitled workspace", () => {
        const settings = { "workbench.colorTheme": "Dark" };
        expect(JSON.parse(createStoredWorkspace(FILE, folders, { absolute: true, settings }))).toEqual({
            folders: [{ path: "/work/project/app" }, { name: "Library", path: "/work/lib" }],
            settings,
        });
    });
});

describe("relocateStoredFolders", () => {
    const TARGET = "/work/saved/web.code-workspace";

    it("relative paths lead to the same folders from the new place; comments, names and other keys stay", () => {
        const content = `{
  "folders": [
    { "path": "app", "name": "App" }, // the app
    { "path": "../lib" }
  ],
  // Two spaces everywhere.
  "settings": { "editor.tabSize": 2 }
}`;
        expect(relocateStoredFolders(content, FILE, TARGET, false)).toBe(content.replace('"app"', '"../project/app"'));
    });

    it("absolute paths stay absolute, unless the workspace was untitled", () => {
        const content = '{ "folders": [{ "path": "/work/lib" }, { "uri": "file:///work/a" }] }';
        expect(relocateStoredFolders(content, FILE, TARGET, false)).toBe(content);
        expect(foldersOf(relocateStoredFolders(content, FILE, TARGET, true))).toEqual([
            { path: "../lib" },
            { uri: "file:///work/a" },
        ]);
    });

    it("entries that name no folder are carried over as written", () => {
        const content = '{ "folders": [null, 1, { "path": "" }, { "path": 1 }, { "path": "app" }] }';
        expect(foldersOf(relocateStoredFolders(content, FILE, TARGET, true))).toEqual([
            null,
            1,
            { path: "" },
            { path: 1 },
            { path: "../project/app" },
        ]);
    });
});

describe("a file that cannot be parsed is refused, not repaired", () => {
    it.each(['{ "folders": [{ "path": "a" } ', '{ "settings": {} }'])("%s", (content) => {
        expect(() => addStoredFolder(content, FILE, "/work/b")).toThrow(WorkspaceFileError);
        expect(() => updateStoredFolders(content, FILE, { remove: ["/work/project/a"] })).toThrow(WorkspaceFileError);
        expect(() => relocateStoredFolders(content, FILE, "/w.code-workspace", false)).toThrow(WorkspaceFileError);
    });
});
