import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// `preLaunchTask` on a watcher: the session starts at the end of the watcher's first cycle and the watcher runs on;
// started again between cycles, the session does not wait. A watcher without a problem matcher is an error after 5 s.

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-debug-demo");
const folder = mkdtempSync(join(tmpdir(), "diode-debug-pre-launch-watch-"));
const helloC = join(folder, "hello.c");

/** One cycle, then it only keeps running: what `tsc --watch` prints. */
const WATCHER = `
console.log("Starting compilation in watch mode...");
setTimeout(() => console.log("Found 0 errors. Watching for file changes."), 1500);
setInterval(() => {}, 1000);
`;

const watchTask = { type: "shell", command: `"${process.execPath}" watcher.cjs`, isBackground: true };
const TASKS_JSON = {
    version: "2.0.0",
    tasks: [
        {
            ...watchTask,
            label: "watch",
            problemMatcher: {
                owner: "watcher",
                pattern: { regexp: "^(.*):(\\d+): (.*)$", file: 1, line: 2, message: 3 },
                background: { beginsPattern: "^Starting compilation", endsPattern: "Watching for file changes" },
            },
        },
        { ...watchTask, label: "silent watch" },
    ],
};
const demo = { type: "demo", request: "launch", program: "./hello" };
const LAUNCH_JSON = {
    version: "0.2.0",
    configurations: [
        { ...demo, name: "Watch and debug", preLaunchTask: "watch" },
        { ...demo, name: "No matcher", preLaunchTask: "silent watch" },
    ],
};

export default defineScenario({
    name: "debug-pre-launch-watch",
    title: "preLaunchTask on a watch task: the session starts at the end of its first cycle, the watcher keeps running",
    seedUserData: userData,
    open: [folder, helloC],
    cols: 120,
    rows: 36,
    // The task is a real shell in a PTY.
    skipOn: ["win32"],
    async prepare() {
        copyFileSync(resolve(repoRoot, "e2e", "fixtures", "debug-provider", "hello.c"), helloC);
        mkdirSync(join(folder, ".diode"), { recursive: true });
        writeFileSync(join(folder, ".diode", "tasks.json"), JSON.stringify(TASKS_JSON, undefined, 4));
        writeFileSync(join(folder, ".diode", "launch.json"), JSON.stringify(LAUNCH_JSON, undefined, 4));
        writeFileSync(join(folder, "watcher.cjs"), WATCHER);
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("int main"));
        await editor.waitForReady();

        await editor.sendKey("F5");
        // The first cycle goes on: the terminal is there, the session is not.
        await editor.waitForText((t) => t.includes("Starting compilation in watch mode"));
        await editor.capture("first-cycle");
        // The adapter stops on entry; the status bar still counts the watcher among the running tasks.
        await editor.waitForText((t) => t.includes("dap:stopped") && t.includes("Hello from ./hello"));
        await editor.capture("session-started");

        // Stopped and started again: the watcher is between cycles, the session starts at once.
        await editor.sendKey("Shift+F5");
        await editor.waitForText((t) => !t.includes("dap:stopped"));
        await editor.sendKey("F5");
        await editor.waitForText((t) => t.includes("dap:stopped"));
        await editor.capture("started-again");
        await editor.sendKey("Shift+F5");
        await editor.waitForText((t) => !t.includes("dap:stopped"));

        await palette(editor, "Debug: Select and Start Debugging");
        await editor.waitForText((t) => t.includes("No matcher"));
        await editor.sendText("No matcher");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Configure Task") && t.includes("Debug Anyway"));
        await editor.capture("not-tracked");
        await editor.sendKey("Escape");
        await editor.waitForText((t) => !t.includes("Configure Task"));
    },
});
