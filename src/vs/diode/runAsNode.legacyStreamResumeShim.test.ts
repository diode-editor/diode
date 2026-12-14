import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ENTRY = fileURLToPath(new URL("./runAsNode.testEntry.ts", import.meta.url));
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SCRIPT = fileURLToPath(new URL("../base/node/__fixtures__/legacyFdSlicerInflate.cjs", import.meta.url));

describe("runAsNode — legacy fd-slicer unzipping on Node 26 (#1376)", () => {
    // Red ("hang") when `installLegacyStreamResumeShim()` is dropped from `runAsNode()`.
    it("a script inflating through an fd-slicer-like stream finishes", () => {
        const result = spawnSync(process.execPath, ["--import", "tsx", ENTRY, SCRIPT], {
            cwd: REPO_ROOT,
            encoding: "utf8",
            timeout: 30_000,
        });
        expect(result.stdout.trim()).toBe("done");
        expect(result.status).toBe(0);
    }, 30_000);
});
