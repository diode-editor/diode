import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, palette } from "./framework.ts";

// A background task with a background problem matcher: a watcher script checks main.txt on every change and prints a
// cycle — begin, errors, end. Problems follow the cycles while the task keeps running. The task is of the build group:
// "Building..." is on the status bar during a cycle, a click on it shows the task's terminal.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-background-task-"));
const mainFile = join(sampleDir, "main.txt");
const slowFile = join(sampleDir, "slow");

/** Reports each line with "TODO"; a cycle lasts while `slow` exists; polling keeps the script the same on every file system. */
const WATCHER = `
const { existsSync, readFileSync } = require("node:fs");
let last;
let checking = false;
setInterval(() => {
    if (checking) {
        if (existsSync("slow")) return;
        checking = false;
        console.log("check finished");
    }
    const text = readFileSync("main.txt", "utf8");
    if (text === last) return;
    last = text;
    console.log("check started");
    text.split("\\n").forEach((line, i) => {
        if (line.includes("TODO")) console.log("main.txt:" + (i + 1) + ": error: unfinished line");
    });
    checking = true;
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
            group: "build",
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

export default defineScenario({
    name: "background-task",
    title: "A background task's problem matcher: Problems and Building... follow the watcher's cycles while the task runs",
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

        await palette(editor, "Tasks: Run Task");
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

        writeFileSync(slowFile, "");
        writeFileSync(mainFile, "first\nsecond\n");
        const frame = await editor.waitForText((t) => t.includes("Building..."));
        await editor.capture("building");
        const at = findTextCell(frame, "Building...");
        if (at === null) throw new Error("Building... is not on the frame");
        await editor.click(at.x, at.y);
        await editor.waitForText((t) => t.includes("check started"));
        await editor.capture("building-clicked");
        rmSync(slowFile);
        await editor.waitForText((t) => !t.includes("Building..."));
        await editor.capture("built");
    },
});
