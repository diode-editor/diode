import { resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// Folders `a` and `b` (shown as `backend`) both have `src/index.ts`, and both have a `.diode/settings.json`.

const fixture = resolve(repoRoot, "e2e", "fixtures", "multiRoot");

export default defineScenario({
    name: "multi-root-labels",
    title: "Multi-root: rows name the folder of a file, Open Folder Settings asks for one",
    open: [
        resolve(fixture, "multiRoot.code-workspace"),
        resolve(fixture, "a", "src", "index.ts"),
        resolve(fixture, "b", "src", "index.ts"),
    ],
    cols: 110,
    rows: 26,
    async run(editor) {
        await editor.waitForText((t) => t.includes('"backend"'));
        await palette(editor, "Explorer: Focus on Open Editors View");
        // The sidebar cuts the end of the longer description.
        await editor.waitForText((t) => /index\.ts a • src[^]*index\.ts backend • /u.test(t));
        await editor.capture("open-editors");

        await palette(editor, "Preferences: Open Folder Settings (JSON)");
        await editor.waitForText((t) => t.includes("Select workspace folder"));
        await editor.capture("pick-folder");
        await editor.sendText("backend");
        await editor.sendKey("Enter");
        // The settings of `b`: `a` has 2 here.
        await editor.waitForText((t) => t.includes('"editor.tabSize": 8'));
        await editor.capture("folder-settings");
    },
});
