import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// Editor config files (`settings.json`, `launch.json`, `keybindings.json`, ...) open as JSON with Comments, as in VS Code:
// the status bar names the language, the `//` line is colored as a comment, and Toggle Line Comment inserts `// `.

const folder = resolve(repoRoot, "e2e", "fixtures", "jsoncConfig");
const settingsFile = resolve(folder, ".diode", "settings.json");

export default defineScenario({
    name: "jsonc-config-files",
    title: "Editor config files open as JSON with Comments",
    open: [folder, settingsFile],
    cols: 100,
    rows: 20,
    async run(editor) {
        await editor.waitForText((t) => t.includes("files.enableTrash") && t.includes("JSON with Comments"));
        await editor.capture("status-bar");

        await editor.sendKey("ArrowDown");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("Ctrl+/");
        await editor.waitForText((t) => t.includes('// "files.enableTrash"'));
        await editor.capture("line-comment");
    },
});
