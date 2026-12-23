import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";

import { clickMenuItem } from "../helpers/bookmarksFixture.ts";

import { defineScenario, palette, type ScenarioDriver } from "./framework.ts";

const sampleDir = mkdtempSync(join(tmpdir(), "diode-close-workspace-"));
const workspaceFile = join(sampleDir, "shop.code-workspace");
const QUESTION = "Do you want to save your workspace";

const isEmptyWindow = (text: string): boolean =>
    text.includes("You have not yet opened a") && text.includes("[ Open Folder ]") && !text.includes("app.ts");

async function pickFolder(editor: ScenarioDriver, category: string, command: string, folder: string): Promise<void> {
    await palette(editor, `${category}: ${command}...`);
    // Until the listing is there, the dialog may still replace its path under the typed one.
    await editor.waitForText(
        (t) => t.includes(command) && !t.includes(`${category}: ${command}`) && / \.\. +│/u.test(t),
    );
    await editor.sendKey("Ctrl+A");
    // With the separator Enter takes the folder itself instead of listing it.
    await editor.sendText(join(sampleDir, folder) + sep);
    await editor.sendKey("Enter");
}

export default defineScenario({
    name: "close-workspace",
    title: "Open Workspace Configuration File, Close Workspace and Close Folder into an empty window, which Reload keeps",
    open: [workspaceFile],
    cols: 110,
    rows: 34,
    prepare() {
        for (const [folder, file] of [
            ["web", "app.ts"],
            ["api", "server.py"],
        ]) {
            mkdirSync(join(sampleDir, folder), { recursive: true });
            writeFileSync(join(sampleDir, folder, file), "");
        }
        writeFileSync(workspaceFile, '{\n    "folders": [{ "path": "web" }]\n}\n');
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("app.ts"));
        await palette(editor, "Workspaces: Open Workspace Configuration File");
        await editor.waitForText((t) => t.includes('"folders"'));
        await editor.capture("configuration-file");

        await editor.sendKey("Alt+f");
        await editor.waitForText((t) => t.includes("Close Workspace"));
        await editor.capture("menu");
        await clickMenuItem(editor, "Close Workspace");
        // The tab stays, as when another folder is opened.
        await editor.waitForText((t) => isEmptyWindow(t) && t.includes('"folders"'));
        await editor.capture("empty");

        await pickFolder(editor, "File", "Open Folder", "web");
        await editor.waitForText((t) => t.includes("app.ts"));
        await pickFolder(editor, "Workspaces", "Add Folder to Workspace", "api");
        await editor.waitForText((t) => /app\.ts[^]*server\.py/u.test(t));
        await palette(editor, "Workspaces: Close Workspace");
        await editor.waitForText((t) => t.includes(QUESTION));
        await editor.sendKey("Escape");
        await editor.waitForText((t) => !t.includes(QUESTION) && /app\.ts[^]*server\.py/u.test(t));
        await palette(editor, "Workspaces: Close Workspace");
        await editor.waitForText((t) => t.includes(QUESTION));
        await clickMenuItem(editor, "Don't Save");
        await editor.waitForText((t) => isEmptyWindow(t) && !t.includes(QUESTION));

        // The window was started with the workspace file: Reload must not open it again. The reloading window takes its
        // socket along: the key gets no answer (docs/TESTING.md).
        await palette(editor, "Reload Window").catch(() => undefined);
        await editor.reconnect();
        await editor.waitForReady();
        await editor.waitForText(isEmptyWindow);
    },
});
