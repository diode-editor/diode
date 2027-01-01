import { basename, resolve } from "node:path";

import { findTextCell, isRunUnderlined } from "../helpers/frame.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// The terminal-link-demo extension starts on `onStartupFinished` (status `links:ready`) and registers a terminal
// link provider: every `TICKET-<n>` in terminal output is a link, Ctrl+click shows "Opened TICKET-<n>".

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-terminal-link");
const LINE = "see TICKET-42 here";
const LINK = "TICKET-42";
const TOOLTIP = "Open ticket";

export default defineScenario({
    name: "terminal-extension-links",
    title: "Terminal links of extensions: a hover underlines an extension's link and shows its tooltip, Ctrl+click and a click in the popup hand it to the extension",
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
        await palette(editor, "Toggle Terminal");
        await editor.waitForText((t) => t.includes("TERMINAL"));
        await editor.waitForText((t) => t.includes(`${basename(repoRoot)}$`) || t.includes("❯"));

        // The empty quotes split the ticket in the command echo: the whole line exists only in the output.
        await editor.sendText(`printf '%s\\n' "see TICKET-""42 here"`);
        await editor.sendKey("Enter");
        const printed = await editor.waitForText((t) => t.includes(LINE));
        const line = findTextCell(printed, LINE);
        if (line === null) throw new Error("the line is not on screen");
        const at = { x: line.x + LINE.indexOf(LINK), y: line.y };

        // A hover without Ctrl: exactly the link's cells get underlined.
        await editor.sendMouse({ action: "move", x: at.x + 2, y: at.y });
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => isRunUnderlined(frame, at, LINK.length),
            { describe: "the extension's link under the pointer underlined" },
        );
        // The mouse rests: the popup shows the link's tooltip. A click on it is the same as Ctrl+click.
        const hovered = await editor.waitForText((t) => t.includes(`${TOOLTIP} (ctrl + click)`));
        await editor.capture("hover");
        const tip = findTextCell(hovered, TOOLTIP);
        if (tip === null) throw new Error("the tooltip is not on screen");
        await editor.sendMouse({ action: "move", x: tip.x + 2, y: tip.y });
        await editor.click(tip.x + 2, tip.y);
        await editor.waitForText((t) => t.includes("Opened TICKET-42") && !t.includes(`${TOOLTIP} (ctrl + click)`));
        await editor.capture("activated-from-popup");
        await palette(editor, "Notifications: Clear All");
        await editor.waitForText((t) => !t.includes("Opened TICKET-42"));

        // Ctrl+click: the extension's handleTerminalLink gets its link back and says so.
        await editor.click(at.x + 2, at.y, { ctrlKey: true });
        await editor.waitForText((t) => t.includes("Opened TICKET-42"));
        await editor.capture("activated");
    },
});
