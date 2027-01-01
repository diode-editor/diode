import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");

export default defineScenario({
    name: "dialogs",
    title: "Dialogs: the file dialog with its button, confirm-save and About",
    open: [repoRoot, sampleFile],
    cols: 120,
    rows: 32,
    async run(editor) {
        await editor.waitForText((t) => t.includes("greeting"));

        // The button carries the `openLabel` of the dialog and does what Enter does: here the path is still a folder.
        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Install from VSIX");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("[ Install ]") && t.includes(".github"));
        await editor.capture("file-dialog");
        await editor.clickNode("#quickInput-ok");
        await editor.waitForText((t) => t.includes("Please select a file."));
        await editor.capture("file-dialog-clicked");
        await editor.sendKey("Escape");
        await editor.waitForText((t) => !t.includes("[ Install ]"));

        await editor.sendText("x");
        await editor.sendKey("Ctrl+W");
        await editor.waitForText((t) => t.includes("Do you want to save"));
        await editor.capture("confirm-save");

        await editor.sendKey("Escape");
        await editor.sendKey("Alt+H");
        await editor.waitForText((t) => t.includes("About"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Version"));
        await editor.capture("about");
    },
});
