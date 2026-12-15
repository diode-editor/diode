import { basename, resolve } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, repoRoot } from "./framework.ts";

// The terminal-link-demo extension starts on `onStartupFinished` (status `links:ready`) and registers a terminal
// link provider: every `TICKET-<n>` in terminal output is a link, Ctrl+click shows "Opened TICKET-<n>".

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-terminal-link");
const LINE = "see TICKET-42 here";
const LINK = "TICKET-42";

export default defineScenario({
    name: "terminal-extension-links",
    title: "Terminal links of extensions: Ctrl+hover underlines an extension's link, Ctrl+click hands it to the extension",
    seedUserData: userData,
    open: [repoRoot],
    cols: 120,
    rows: 32,
    env: {
        SHELL: "/bin/bash",
        PS1: "diode$ ",
        PROMPT_COMMAND: "",
    },
    // node-pty spawns a real PTY — like terminal.scenario.ts, Linux only.
    skipOn: ["win32", "darwin"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("links:ready"), { timeoutMs: 20_000 });
        await editor.sendKey("Alt+V");
        await editor.waitForText((t) => t.includes("Command Palette"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("File: Save"));
        await editor.sendText("Toggle Terminal");
        await editor.waitForText((t) => t.includes("Toggle Terminal"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("TERMINAL"));
        await editor.waitForText((t) => t.includes(`${basename(repoRoot)}$`) || t.includes("❯"));

        // The empty quotes split the ticket in the command echo: the whole line exists only in the output.
        await editor.sendText(`printf '%s\\n' "see TICKET-""42 here"`);
        await editor.sendKey("Enter");
        const printed = await editor.waitForText((t) => t.includes(LINE));
        const line = findTextCell(printed, LINE);
        if (line === null) throw new Error("the line is not on screen");
        const at = { x: line.x + LINE.indexOf(LINK), y: line.y };

        // Ctrl+hover: exactly the link's cells get underlined.
        await editor.sendMouse({ action: "move", x: at.x + 2, y: at.y, ctrlKey: true });
        const deadline = Date.now() + 10_000;
        for (;;) {
            const frame = await editor.captureFrame();
            const style = (x: number): number => frame.cells[at.y * frame.cols + x].style;
            const underlined = Array.from({ length: LINK.length }, (_, i) => style(at.x + i)).every(
                (s) => (s & StyleFlags.Underline) !== 0,
            );
            const around = [at.x - 1, at.x + LINK.length].some((x) => (style(x) & StyleFlags.Underline) !== 0);
            if (underlined && !around) break;
            if (Date.now() > deadline) throw new Error("the extension's link under the pointer is not underlined");
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        await editor.capture("ctrl-hover");

        // Ctrl+click: the extension's handleTerminalLink gets its link back and says so.
        await editor.click(at.x + 2, at.y, { ctrlKey: true });
        await editor.waitForText((t) => t.includes("Opened TICKET-42"));
        await editor.capture("activated");
    },
});
