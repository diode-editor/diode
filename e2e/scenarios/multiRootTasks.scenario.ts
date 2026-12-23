import { resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// Folders `a` and `b` (shown as `backend`) both have a task `build`; the workspace file has `ship`.

const fixture = resolve(repoRoot, "e2e", "fixtures", "multiRootTasks");

export default defineScenario({
    name: "multi-root-tasks",
    title: "Multi-root: Run Task lists the tasks of every folder and of the workspace file, each runs in its folder",
    open: [resolve(fixture, "multiRootTasks.code-workspace")],
    cols: 110,
    rows: 28,
    // A real shell in a PTY, like the tasks scenario.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("backend"));
        await palette(editor, "Tasks: Run Task");
        await editor.waitForText((t) =>
            /build +a\b[^]*build +backend[^]*ship +multiRootTasks\.code-workspace/u.test(t),
        );
        await editor.capture("run-task-picker");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Executing task in folder b:") && /^\W*building in b\b/mu.test(t));
        await editor.capture("build-of-backend");

        await palette(editor, "Tasks: Configure Task");
        await editor.waitForText((t) => t.includes("Select a task to configure") && t.includes("ship"));
        await editor.sendText("ship");
        await editor.waitForText((t) => !/build +backend/u.test(t));
        await editor.sendKey("Enter");
        // Opened at the task of the workspace file.
        await editor.waitForText((t) => t.includes('"label": "ship"'));
        await editor.capture("configure-workspace-file-task");
    },
});
