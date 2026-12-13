import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// Line 2 is a paragraph of 363 characters that wraps into several rows at 80 columns; then 60 short
// lines in blocks of ten, each block followed by a blank line.
const sampleFile = resolve(repoRoot, "e2e", "fixtures", "cursorMove.txt");

export default defineScenario({
    name: "cursor-move",
    title: "cursorMove from keybindings.json",
    open: [sampleFile],
    cols: 80,
    rows: 24,
    settings: { "editor.wordWrap": "on" },
    userKeybindings: [
        { key: "ctrl+alt+j", command: "cursorMove", args: { to: "down", by: "wrappedLine" } },
        { key: "ctrl+alt+k", command: "cursorMove", args: { to: "down", by: "line", value: 2 } },
        { key: "ctrl+alt+n", command: "cursorMove", args: { to: "nextBlankLine" } },
        { key: "ctrl+alt+m", command: "cursorMove", args: { to: "viewPortCenter", by: "line" } },
    ],
    async run(editor) {
        await editor.waitForText((t) => t.includes("Ln 1, Col 1"), { timeoutMs: 20_000 });
        await editor.sendKey("ArrowDown");
        await editor.waitForText((t) => t.includes("Ln 2, Col 1"), { timeoutMs: 5000 });
        await editor.capture("start");

        // One screen row down stays on the wrapped line 2.
        await editor.sendKey("Ctrl+Alt+j");
        await editor.waitForText((t) => /Ln 2, Col [6-9]\d/.test(t), { timeoutMs: 5000 });
        await editor.capture("next-screen-row");

        // Two document lines down: the wrapped line is one.
        await editor.sendKey("Ctrl+Alt+k");
        await editor.waitForText((t) => t.includes("Ln 4, Col 7"), { timeoutMs: 5000 });
        await editor.capture("two-lines-down");

        // The blank line after the first block of ten.
        await editor.sendKey("Ctrl+Alt+n");
        await editor.waitForText((t) => t.includes("Ln 14, Col 1"), { timeoutMs: 5000 });
        await editor.capture("next-blank-line");

        // The middle of the window.
        await editor.sendKey("Ctrl+Alt+m");
        await editor.waitForText((t) => /Ln (8|9|10), Col 1/.test(t), { timeoutMs: 5000 });
        await editor.capture("viewport-center");
    },
});
