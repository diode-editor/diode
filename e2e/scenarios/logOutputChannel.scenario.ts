import { resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// The log-channel-demo extension writes `info("a", { b: 1 }, 2)`, `error(new Error("boom"))` and `debug(...)` to its
// `{ log: true }` channel on activation and on "Log Demo: Write Lines"; the status bar shows the channel's logLevel.

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-log-channel");
const notesFile = resolve(repoRoot, "e2e", "fixtures", "activationOnCommand", "notes.txt");

export default defineScenario({
    name: "log-output-channel",
    title: "LogOutputChannel: arguments and Error stacks in the line, the window log level filters and is followed",
    seedUserData: userData,
    open: [notesFile],
    cols: 120,
    rows: 32,
    async run(editor) {
        await editor.waitForText((t) => t.includes("log:Info"), { timeoutMs: 20_000 });

        await palette(editor, "Log Demo: Write Lines");
        await editor.waitForText((t) => t.includes('[info] a {"b":1} 2') && t.includes("[error] Error: boom"));
        await editor.waitForText((t) => t.includes("at write ("));
        if ((await editor.getOutput("Log Demo")).includes("hidden until Debug"))
            throw new Error("a debug line is written at the Info level");
        await editor.capture("info-level");

        await palette(editor, "Developer: Set Log Level...");
        await editor.waitForText((t) => t.includes("Warning"));
        await editor.sendText("Debug");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("log:Debug"));

        await palette(editor, "Log Demo: Write Lines");
        await editor.waitForText((t) => t.includes("[debug] hidden until Debug"));
        await editor.capture("debug-level");
    },
});
