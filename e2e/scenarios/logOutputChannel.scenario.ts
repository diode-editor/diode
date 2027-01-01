import { resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// The log-channel-demo extension writes `info("a", { b: 1 }, 2)`, `error(new Error("boom"))`, `debug(...)` and
// `trace(...)` to its `{ log: true }` channel on activation and on "Log Demo: Write Lines"; the status bar shows the channel's logLevel.

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-log-channel");
const notesFile = resolve(repoRoot, "e2e", "fixtures", "activationOnCommand", "notes.txt");

export default defineScenario({
    name: "log-output-channel",
    title: "LogOutputChannel: arguments and Error stacks in the line, the window log level is followed, a channel has its own",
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
        if ((await editor.getOutput("Log Demo")).includes("hidden until Trace"))
            throw new Error("a trace line is written at the Debug level");
        await editor.capture("debug-level");

        // The channel's own level: the Extension Logs section, then the channel's list of levels.
        await palette(editor, "Developer: Set Log Level...");
        await editor.waitForText((t) => t.includes("Extension Logs"));
        await editor.capture("channels");
        await editor.sendText("Log Demo");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Log Demo: Select log level"));
        await editor.capture("channel-levels");
        await editor.sendText("Trace");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("log:Trace"));

        await palette(editor, "Log Demo: Write Lines");
        await editor.waitForText((t) => t.includes("[trace] hidden until Trace"));
        await editor.capture("channel-trace");

        // The first list shows the level that differs from the window's.
        await palette(editor, "Developer: Set Log Level...");
        await editor.waitForText((t) => /Log Demo\s+Trace/.test(t));
        await editor.capture("channels-with-level");
    },
});
