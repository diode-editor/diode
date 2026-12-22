import * as fs from "node:fs";
import * as path from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createTempWorkspace, type ITempWorkspace } from "../../../../TestUtils/TempWorkspace.ts";
import { isUntitledWorkspaceFile } from "../common/workspaceFile.ts";

import { createUntitledWorkspace } from "./untitledWorkspace.ts";

let ws: ITempWorkspace;
beforeEach(() => {
    ws = createTempWorkspace({ prefix: "diode-create-untitled-" });
});
afterEach(() => {
    ws.dispose();
});

it("createUntitledWorkspace writes a workspace of the folders with absolute paths and nothing else", async () => {
    const home = ws.path("deep/Workspaces");
    const { file, contents } = await createUntitledWorkspace(home, ["/p/web", "/p/api"]);

    expect(isUntitledWorkspaceFile(file, home)).toBe(true);
    expect(fs.readdirSync(path.dirname(file))).toEqual(["workspace.json"]);
    expect(JSON.parse(fs.readFileSync(file, "utf-8"))).toEqual({ folders: [{ path: "/p/web" }, { path: "/p/api" }] });
    expect(contents.folders).toEqual([
        { path: "/p/web", name: "web" },
        { path: "/p/api", name: "api" },
    ]);
});

it("the file appears at once, never half-written: another window starting would delete it", async () => {
    const rename = vi.spyOn(fs.promises, "rename").mockRejectedValueOnce(new Error("no rename"));
    try {
        await expect(createUntitledWorkspace(ws.path("Workspaces"), ["/p/web", "/p/api"])).rejects.toThrow("no rename");
    } finally {
        rename.mockRestore();
    }

    const [id] = fs.readdirSync(ws.path("Workspaces"));
    expect(fs.readdirSync(ws.path(`Workspaces/${id}`))).toEqual([]);
});
