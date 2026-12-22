import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// Folder `a` has `editor.tabSize` 2 and hides its `generated`, folder `b` (shown as `backend`) has `editor.tabSize` 8 and
// hides nothing. Both files are indented with a tab.

const fixture = resolve(repoRoot, "e2e", "fixtures", "multiRoot");

export default defineScenario({
    name: "multi-root-settings",
    title: "Multi-root: every folder with its own .diode/settings.json",
    open: [
        resolve(fixture, "multiRoot.code-workspace"),
        resolve(fixture, "a", "app.ts"),
        resolve(fixture, "b", "server.py"),
    ],
    cols: 110,
    rows: 26,
    async run(editor) {
        // The only `generated` row of the Explorer is under `backend`.
        await editor.waitForText(
            (t) => t.includes("Tab Size: 8") && t.split("generated").length === 2 && /backend[^]*generated/u.test(t),
        );
        await editor.capture("backend-tab-8");

        await editor.sendKey("Ctrl+PageUp");
        await editor.waitForText((t) => t.includes("Tab Size: 2") && t.includes('return "a"'));
        await editor.capture("a-tab-2");
    },
});
