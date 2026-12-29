import { resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

const fixture = resolve(repoRoot, "e2e", "fixtures", "buildTask");

export default defineScenario({
    name: "build-task",
    title: "Run Build Task: the default task, the one for the active file by a glob; Run Test Task: the group's picker",
    open: [fixture],
    cols: 110,
    rows: 28,
    // A real shell in a PTY, like the tasks scenario.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("README.md"));

        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Alt+B");
        await editor.waitForText((t) => t.includes("Executing task: echo making everything"));
        await editor.capture("default-build-task");

        // With a markdown file active the task whose glob matches it goes first.
        await editor.sendKey("Ctrl+P");
        await editor.waitForNode("#quickInput");
        await editor.sendText("README");
        await editor.waitForText((t) => /README\.md[^]*README\.md/u.test(t));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("# build task demo"));
        await palette(editor, "Tasks: Run Build Task");
        await editor.waitForText((t) => t.includes("Executing task: echo building docs"));
        await editor.capture("glob-build-task");

        await palette(editor, "Tasks: Run Test Task");
        await editor.waitForText(
            (t) => t.includes("Select the test task to run") && /integration[^]*unit +Fast/u.test(t),
        );
        await editor.capture("test-task-picker");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Executing task: echo integration tests"));
        await editor.capture("test-task");
    },
});
