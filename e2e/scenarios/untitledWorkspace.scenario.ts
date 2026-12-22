import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";

import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, palette } from "./framework.ts";

// Add Folder and Save As write files, so the folders live in a temporary directory.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-untitled-workspace-"));
const savedFile = join(sampleDir, "shop.code-workspace");

export default defineScenario({
    name: "untitled-workspace",
    title: "Add Folder in a folder window starts an untitled workspace, Save Workspace As names it",
    open: [join(sampleDir, "web")],
    cols: 120,
    rows: 26,
    prepare() {
        for (const [folder, file, text] of [
            ["web", "app.ts", "export const shop = 1;\n"],
            ["api", "server.py", ""],
        ]) {
            mkdirSync(join(sampleDir, folder), { recursive: true });
            writeFileSync(join(sampleDir, folder, file), text);
        }
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("app.ts"));
        await editor.sendKey("Ctrl+P");
        await editor.sendText("app.ts");
        await editor.waitForText((t) => (t.match(/app\.ts/gu)?.length ?? 0) >= 3);
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("export const shop"));
        await editor.sendText("// draft ");
        await editor.waitForText((t) => t.includes("// draft export const shop"));

        await palette(editor, "Workspaces: Add Folder to Workspace...");
        await editor.waitForText((t) => t.includes("Add Folder to Workspace") && !t.includes("Workspaces: Add"));
        await editor.sendKey("Ctrl+A");
        // With the separator Enter takes the folder itself instead of listing it.
        await editor.sendText(join(sampleDir, "api") + sep);
        await editor.sendKey("Enter");
        // The unsaved edit is still in its tab.
        await editor.waitForText(
            (t) => /web[^]*app\.ts[^]*api[^]*server\.py/u.test(t) && t.includes("// draft export const shop"),
        );
        await editor.capture("untitled");

        await palette(editor, "Workspaces: Save Workspace As...");
        await editor.waitForText((t) => t.includes("Save Workspace") && !t.includes("Workspaces: Save"));
        await editor.capture("dialog");
        await editor.sendKey("Ctrl+A");
        await editor.sendText(savedFile);
        await editor.sendKey("Enter");
        await waitUntil(
            () => Promise.resolve(existsSync(savedFile) ? readFileSync(savedFile, "utf-8") : ""),
            (text) => text.includes('"web"') && text.includes('"api"'),
            { describe: "the saved workspace file with relative paths" },
        );
        await editor.waitForText((t) => /shop \(W/iu.test(t) && t.includes("// draft export const shop"));
        await editor.capture("saved");
    },
});
