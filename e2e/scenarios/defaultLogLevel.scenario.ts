import { resolve } from "node:path";

import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, palette, repoRoot, type ScenarioDriver } from "./framework.ts";

// "Set as Default Log Level" in Developer: Set Log Level..., for the window and for one extension, and the next launch
// with the same user data. The demo extension prints `env.logLevel` and its channel's level in the status bar.

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-default-log-level");
const notesFile = resolve(repoRoot, "e2e", "fixtures", "activationOnCommand", "notes.txt");

/** `check-all` with the default (non Nerd Font) or the Nerd Font icons. */
const CHECK_ALL = ["\u{ebb1}", "✓"];

/** Leaves the level alone in the list, so the only row is the active one and shows its button. */
async function setAsDefault(editor: ScenarioDriver, level: string, shot: string): Promise<void> {
    await editor.sendText(level);
    await editor.waitForText((t) => t.includes(level) && !t.includes("Warning"));
    await editor.capture(shot);
    const frame = await editor.captureFrame();
    const button = CHECK_ALL.map((icon) => findTextCell(frame, icon)).find((cell) => cell !== null);
    if (button === undefined) throw new Error("no Set as Default Log Level button");
    await editor.click(button.x, button.y);
}

export default defineScenario({
    name: "default-log-level",
    title: "Set as Default Log Level: the window's and an extension's level are kept between launches",
    seedUserData: userData,
    open: [notesFile],
    cols: 120,
    rows: 32,
    // Linux only: the extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("env:Info demo:Info"), { timeoutMs: 20_000 });

        await palette(editor, "Developer: Set Log Level...");
        await editor.waitForText((t) => t.includes("Extension Logs"));
        await setAsDefault(editor, "Debug", "window-level-button");
        await editor.waitForText((t) => t.includes("env:Debug demo:Debug"));

        await palette(editor, "Developer: Set Log Level...");
        await editor.waitForText((t) => t.includes("Extension Logs") && /Debug\s+Default/.test(t));
        await editor.capture("window-default");
        await editor.sendText("Demo");
        await editor.waitForText((t) => t.includes("Demo") && !t.includes("Warning"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Demo: Select log level"));
        await setAsDefault(editor, "Trace", "channel-level-button");
        await editor.waitForText((t) => t.includes("env:Debug demo:Trace"));

        // A new process with the same user data and no `--log`. It takes the socket along: Enter may get no answer.
        await palette(editor, "Reload Window").catch(() => undefined);
        await editor.reconnect();
        await editor.waitForText((t) => t.includes("env:Debug demo:Trace"), { timeoutMs: 20_000 });
        if (!(await editor.getOutput("Demo")).includes("[trace] first line of the channel"))
            throw new Error("the channel is not at Trace from its first line");
        await editor.capture("after-restart");
    },
});
