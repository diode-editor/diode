import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ScenarioDriver } from "./framework.ts";
import { defineScenario } from "./framework.ts";

// A background task with a background problem matcher: a watcher script checks main.txt on every change and prints a
// cycle — begin, errors, end. Problems follow the cycles while the task keeps running.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-background-task-"));
const mainFile = join(sampleDir, "main.txt");

/** Reports each line with "TODO"; polling keeps the script the same on every file system. */
const WATCHER = `
const { readFileSync } = require("node:fs");
let last;
setInterval(() => {
    const text = readFileSync("main.txt", "utf8");
    if (text === last) return;
    last = text;
    console.log("check started");
    text.split("\\n").forEach((line, i) => {
        if (line.includes("TODO")) console.log("main.txt:" + (i + 1) + ": error: unfinished line");
    });
    console.log("check finished");
}, 100);
`;

const TASKS_JSON = {
    version: "2.0.0",
    tasks: [
        {
            label: "watch",
            type: "shell",
            command: `"${process.execPath}" watcher.cjs`,
            isBackground: true,
            presentation: { reveal: "never", revealProblems: "onProblem" },
            problemMatcher: {
                owner: "watcher",
                source: "watcher",
                fileLocation: ["relative", "${workspaceFolder}"],
                pattern: { regexp: "^(.*):(\\d+): (error): (.*)$", file: 1, line: 2, severity: 3, message: 4 },
                background: { beginsPattern: "^check started$", endsPattern: "^check finished$" },
            },
        },
    ],
};

async function runCommand(editor: ScenarioDriver, title: string): Promise<void> {
    await editor.sendKey("F1");
    await editor.waitForNode("#quickInput");
    await editor.sendText(title);
    await editor.waitForText((t) => t.includes(title));
    await editor.sendKey("Enter");
}

export default defineScenario({
    name: "background-task",
    title: "A background task's problem matcher: Problems follow the watcher's cycles while the task keeps running",
    open: [sampleDir],
    cols: 120,
    rows: 30,
    // The task is a real shell in a PTY.
    skipOn: ["win32"],
    async prepare() {
        mkdirSync(join(sampleDir, ".diode"), { recursive: true });
        writeFileSync(join(sampleDir, ".diode", "tasks.json"), JSON.stringify(TASKS_JSON, undefined, 4));
        writeFileSync(join(sampleDir, "watcher.cjs"), WATCHER);
        writeFileSync(mainFile, "first\nTODO second\n");
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("watcher.cjs"));

        await runCommand(editor, "Tasks: Run Task");
        await editor.waitForText((t) => t.includes("Select the task to run"));
        await editor.sendText("watch");
        await editor.sendKey("Enter");
        // The end of the first cycle opens Problems by itself.
        await editor.waitForText((t) => t.includes("unfinished line"));
        await editor.capture("cycle-with-error");

        writeFileSync(mainFile, "first\nsecond\n");
        await editor.waitForText((t) => t.includes("No problems have been detected in the workspace."));
        await editor.capture("clean-cycle");

        writeFileSync(mainFile, "TODO first\nsecond\n");
        await editor.waitForText((t) => t.includes("unfinished line"));
        await editor.capture("error-is-back");
    },
});
