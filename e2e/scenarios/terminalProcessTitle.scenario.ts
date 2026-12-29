import { resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// The terminal-demo extension lists `window.terminals` by name in its `ls:` status bar item (on its List command).

const sampleFile = resolve(repoRoot, "AGENTS.md");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-terminal-demo");

export default defineScenario({
    name: "terminal-process-title",
    title: "Integrated terminal: the tab and Terminal.name follow the foreground process, a given name stays",
    seedUserData: userData,
    open: [sampleFile],
    cols: 120,
    rows: 30,
    env: { SHELL: "/bin/bash" },
    // node-pty is Unix-only in the current packaging (as in terminal.scenario.ts).
    skipOn: ["win32", "darwin"],
    async run(editor) {
        // The row of the panel's tabs: the single terminal's name is at its right end.
        const waitForTitle = (name: string) =>
            editor.waitForText((t) => new RegExp(`TERMINAL.*\\b${name}\\b`, "u").test(t));

        await editor.waitForText((t) => t.includes("act:-"), { timeoutMs: 20_000 });
        await palette(editor, "Terminal: Create New Terminal");
        await waitForTitle("bash");
        await editor.capture("shell");

        await editor.sendText("top");
        await editor.sendKey("Enter");
        await waitForTitle("top");
        await palette(editor, "Terminal Demo: List Terminals");
        await editor.waitForText((t) => /ls:top\b/u.test(t));
        await editor.capture("top");

        await editor.sendText("q");
        await waitForTitle("bash");
        await palette(editor, "Terminal Demo: List Terminals");
        await editor.waitForText((t) => /ls:bash\b/u.test(t));
        await editor.capture("back-to-shell");

        // A terminal named by the extension keeps its name.
        await palette(editor, "Terminal Demo: Run in Terminal");
        await editor.waitForText((t) => t.includes("hello from Demo Runner"), { timeoutMs: 15_000 });
        await editor.sendText("top");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("load average"));
        await palette(editor, "Terminal Demo: List Terminals");
        await editor.waitForText((t) => t.includes("ls:bash,Demo Runner"));
        await editor.capture("named");
    },
});
