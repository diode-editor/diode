import { cpSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

const fixture = resolve(repoRoot, "e2e", "fixtures", "buildTask");
// A copy: Configure Default Build/Test Task writes to tasks.json, and the committed fixture must stay clean.
const sampleDir = join(mkdtempSync(join(tmpdir(), "diode-build-task-")), "demo");

export default defineScenario({
    name: "build-task",
    title: "Run Build/Test Task: the default, a glob for the active file, the picker; Configure Default Build/Test Task",
    open: [sampleDir],
    cols: 110,
    rows: 28,
    // A real shell in a PTY, like the tasks scenario.
    skipOn: ["win32"],
    prepare() {
        cpSync(fixture, sampleDir, { recursive: true });
        return Promise.resolve();
    },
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

        await palette(editor, "Tasks: Configure Default Test Task");
        await editor.waitForText((t) => t.includes("Select the task to be used as the default test task"));
        await editor.sendText("unit");
        await editor.waitForText((t) => /unit +Fast/u.test(t) && !t.includes("│ make"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes('"group": { "kind": "test", "isDefault": true }'));
        await editor.capture("default-test-task-configured");

        // tasks.json is the active file now, no glob matches it: `make` is the current default.
        await palette(editor, "Tasks: Configure Default Build Task");
        await editor.waitForText((t) => t.includes("is already marked as the default build task"));
        await editor.capture("default-build-task-picker");
        await editor.sendText("integration");
        await editor.waitForText((t) => !t.includes("is already marked"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) =>
            /echo integration tests[^]*"group": \{ "kind": "build", "isDefault": true \}/u.test(t),
        );
        await editor.capture("default-build-task-configured");
        const written = readFileSync(join(sampleDir, ".diode", "tasks.json"), "utf-8");
        if (!written.includes("// Tasks for the build-task scenario") || !written.includes('"group": "build"')) {
            throw new Error(
                `Configure Default Build Task: the comment is lost or the old default is not demoted:\n${written}`,
            );
        }

        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Alt+B");
        await editor.waitForText((t) => /(Executing task: echo integration tests[^]*){2}/u.test(t));
        await editor.capture("new-default-build-task");
    },
});
