import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, repoRoot } from "./framework.ts";

// The `folder-config-demo` extension shows `folderConfigDemo.label` read with the scope of the active file. The workspace
// lives in a temp directory: the command writes into a folder's `.diode/settings.json`.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-folder-config-demo-"));
const settingsFile = (folder: string): string => join(sampleDir, folder, ".diode", "settings.json");
const original = (folder: string): string => JSON.stringify({ "folderConfigDemo.label": `of-${folder}` });

export default defineScenario({
    name: "multi-root-extension-settings",
    title: "Multi-root: an extension reads and writes the settings of the active file's folder",
    seedUserData: resolve(repoRoot, "e2e", "fixtures", "user-data-with-folder-config"),
    open: [join(sampleDir, "demo.code-workspace"), join(sampleDir, "a", "one.txt"), join(sampleDir, "b", "two.txt")],
    cols: 120,
    rows: 26,
    skipOn: ["win32", "darwin"],
    prepare() {
        writeFileSync(join(sampleDir, "demo.code-workspace"), '{ "folders": [{ "path": "a" }, { "path": "b" }] }\n');
        for (const [folder, file] of [
            ["a", "one.txt"],
            ["b", "two.txt"],
        ]) {
            mkdirSync(join(sampleDir, folder, ".diode"), { recursive: true });
            writeFileSync(settingsFile(folder), original(folder));
            writeFileSync(join(sampleDir, folder, file), `a file of ${folder}\n`);
        }
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("label=of-b folder=of-b"), { timeoutMs: 20_000 });
        await editor.capture("folder-b");

        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Folder Config Demo: Write");
        await editor.waitForText((t) => t.includes("Folder Config Demo: Write to the Folder"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("label=written folder=written"), { timeoutMs: 10_000 });
        await waitUntil(
            () => Promise.resolve(readFileSync(settingsFile("b"), "utf8")),
            (text) => text.includes('"written"'),
            { describe: "the key in b/.diode/settings.json", timeoutMs: 5000, intervalMs: 100 },
        );
        await editor.capture("folder-b-written");

        await editor.sendKey("Ctrl+PageUp");
        await editor.waitForText((t) => t.includes("label=of-a folder=of-a") && t.includes("a file of a"));
        await editor.capture("folder-a");
    },
});
