import { resolve } from "node:path";

import { defineScenario, palette, repoRoot, type ScenarioDriver } from "./framework.ts";

const folder = resolve(repoRoot, "e2e", "fixtures", "taskDependsOn");

async function runTask(editor: ScenarioDriver, label: string): Promise<void> {
    await palette(editor, "Tasks: Run Task");
    await editor.waitForText((t) => t.includes("Select the task to run"));
    await editor.sendText(label);
    await editor.sendKey("Enter");
}

export default defineScenario({
    name: "task-depends-on",
    title: "dependsOn: a sequence of tasks, then the task's own command; a failed dependency; a cycle",
    open: [folder],
    cols: 110,
    rows: 40,
    // A real shell in a PTY, like the tasks scenario.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("README.md"));

        // release → all (composite) → lint, then compile; its own command goes last.
        await runTask(editor, "release");
        await editor.waitForText((t) =>
            / compiled [^]*Executing task: echo released[^]* released [^]*press any key/u.test(t),
        );
        await editor.capture("sequence-then-command");

        await runTask(editor, "failing");
        await editor.waitForText((t) => t.includes("exit code: 3"));
        await editor.capture("failed-dependency");

        await runTask(editor, "loop");
        await editor.waitForText((t) => t.includes('There is a dependency cycle. See task "loop".'));
        await editor.capture("dependency-cycle");
    },
});
