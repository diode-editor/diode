import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";

import { clickMenuItem } from "../helpers/bookmarksFixture.ts";
import { findTextCell } from "../helpers/frame.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, palette } from "./framework.ts";

// The commands rewrite the `.code-workspace`, so the workspace lives in a temporary directory.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-workspace-folders-"));
const workspaceFile = join(sampleDir, "shop.code-workspace");
const COMMENT = "// The team's folders.";

export default defineScenario({
    name: "workspace-folders",
    title: "Add Folder to Workspace from the palette, Remove Folder from Workspace from the root's menu",
    open: [workspaceFile],
    cols: 110,
    rows: 26,
    prepare() {
        for (const [folder, file] of [
            ["web", "app.ts"],
            ["api", "server.py"],
        ]) {
            mkdirSync(join(sampleDir, folder), { recursive: true });
            writeFileSync(join(sampleDir, folder, file), "");
        }
        writeFileSync(workspaceFile, `{\n    ${COMMENT}\n    "folders": [{ "path": "web" }]\n}\n`);
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("app.ts"));

        await palette(editor, "Workspaces: Add Folder to Workspace...");
        await editor.waitForText((t) => t.includes("Add Folder to Workspace") && !t.includes("Workspaces: Add"));
        await editor.capture("dialog");
        await editor.sendKey("Ctrl+A");
        // With the separator Enter takes the folder itself instead of listing it.
        await editor.sendText(join(sampleDir, "api") + sep);
        await editor.sendKey("Enter");
        await editor.waitForText((t) => /app\.ts[^]*api[^]*server\.py/u.test(t));
        await editor.capture("added");

        const file = findTextCell(await editor.captureFrame(), "server.py");
        if (file === null) throw new Error("no server.py row");
        // The row of its folder is right above.
        await editor.sendMouse({ action: "press", button: "right", x: file.x, y: file.y - 1 });
        await editor.sendMouse({ action: "release", button: "right", x: file.x, y: file.y - 1 });
        await editor.waitForText((t) => t.includes("Remove Folder from Workspace"));
        await editor.capture("menu");
        await clickMenuItem(editor, "Remove Folder from Workspace");

        await editor.waitForText((t) => t.includes("app.ts") && !t.includes("server.py"));
        await waitUntil(
            () => Promise.resolve(readFileSync(workspaceFile, "utf-8")),
            (text) => text.includes(COMMENT) && text.includes('"web"') && !text.includes('"api"'),
            { describe: "the workspace file without the removed folder, its comment kept" },
        );
        await editor.capture("removed");
    },
});
