import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// Folders `a` and `b` (shown as `backend`) both have `src/index.ts`; `a` excludes its `generated`, `b` does not.

const fixture = resolve(repoRoot, "e2e", "fixtures", "multiRoot");

export default defineScenario({
    name: "multi-root-quick-open",
    title: "Multi-root: Quick Open finds the files of every folder, the folder's name narrows it",
    open: [resolve(fixture, "multiRoot.code-workspace")],
    cols: 110,
    rows: 26,
    async run(editor) {
        await editor.waitForText((t) => t.includes("backend"));
        await editor.sendKey("Ctrl+P");
        await editor.waitForNode("#quickInput");
        await editor.sendText("index");
        await editor.waitForText((t) => /index\.ts +a • src/u.test(t) && /index\.ts +backend • src/u.test(t));
        await editor.capture("both-folders");

        await editor.sendKey("Escape");
        await editor.waitForText((t) => !t.includes("a • src"));
        await editor.sendKey("Ctrl+P");
        await editor.waitForNode("#quickInput");
        await editor.sendText("backend/index");
        await editor.waitForText((t) => t.includes("backend • src") && !t.includes("a • src"));
        await editor.capture("one-folder");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes('name = "backend"'));
        await editor.capture("opened");
    },
});
