import * as fs from "node:fs";
import * as path from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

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
