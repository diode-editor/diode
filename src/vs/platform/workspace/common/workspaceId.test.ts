import * as crypto from "node:crypto";
import * as path from "node:path";

import { describe, expect, it } from "vitest";

import { computeWorkspaceId } from "./workspaceId.ts";

describe("computeWorkspaceId", () => {
    // The format is a layout already on users' disks: changing the formula means migrating directories.
    it("returns sha256 hex of the absolute folder path, as vscode does", () => {
        const expected = crypto.createHash("sha256").update("/projects/app").digest("hex");
        expect(computeWorkspaceId("/projects/app")).toBe(expected);
        expect(computeWorkspaceId("/projects/app")).toMatch(/^[0-9a-f]{64}$/);
    });

    // The same folder named differently must yield ONE project:
    // otherwise `diode .` and `diode /abs/path` would open different session stores.
    it("normalizes the path before hashing", () => {
        const canonical = computeWorkspaceId("/projects/app");
        expect(computeWorkspaceId("/projects/app/")).toBe(canonical);
        expect(computeWorkspaceId("/projects/./app")).toBe(canonical);
        expect(computeWorkspaceId("/projects/sub/../app")).toBe(canonical);
    });

    // `C:` at the start of the window, `c:` from `Uri.fsPath` when the folders change.
    it("a drive letter has no case; the upper one keeps the ids already on disk", () => {
        const upper = crypto.createHash("sha256").update(path.resolve("C:\\work\\App")).digest("hex");
        expect(computeWorkspaceId("C:\\work\\App")).toBe(upper);
        expect(computeWorkspaceId("c:\\work\\App")).toBe(upper);
        expect(computeWorkspaceId("c:\\work\\app")).not.toBe(upper);
        expect(computeWorkspaceId("/x/c:/app")).not.toBe(computeWorkspaceId("/x/C:/app"));
    });

    it("different folders get different ids", () => {
        expect(computeWorkspaceId("/projects/a")).not.toBe(computeWorkspaceId("/projects/b"));
    });

    it("a relative path resolves against cwd", () => {
        expect(computeWorkspaceId("sub/dir")).toBe(computeWorkspaceId(`${process.cwd()}/sub/dir`));
    });
});
