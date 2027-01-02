import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, repoRoot } from "./framework.ts";

// The mouse at rest over the text of an editor shows the hover of that place (`editor.hover.delay`), above its line.
// `decoration-hover` gives the name after each `const` a `hoverMessage`, puts a Git Blame-shaped `after` text with its
// own `hoverMessage` at the end of the line and a diagnostic over the line; no hover provider answers in a text file.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-mouse-hover-"));
const file = join(sampleDir, "sample.txt");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-decoration-hover");

const LINE = "const answer = 42";
const BLAME = "Ann, 2 days ago";
const DIAGNOSTIC = "Prefer let";
const TEXT = [...Array.from({ length: 8 }, (_, i) => `plain line ${String(i + 1)}`), LINE, "the last line", ""].join(
    "\n",
);

export default defineScenario({
    name: "editor-mouse-hover",
    title: "Editor hover under the mouse: a name, the blame after the line, a pause before it hides, closed by a key",
    seedUserData: userData,
    // Longer than the default 300 ms: a slow machine takes the frame inside the pause too.
    settings: { "editor.hover.hidingDelay": 2000 },
    open: [sampleDir, file],
    cols: 90,
    rows: 20,
    // The extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async prepare() {
        writeFileSync(file, TEXT);
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes(`${LINE}  ${BLAME}`), { timeoutMs: 20_000 });
        await editor.waitForReady();
        const start = findTextCell(await editor.captureFrame(), LINE);
        if (start === null) throw new Error(`"${LINE}" is not on screen`);
        const { x, y } = start;
        const moveTo = (column: number, dy = 0) =>
            editor.sendMouse({ action: "move", button: "none", x: x + column, y: y + dy });

        await moveTo(LINE.indexOf("answer") + 2);
        const named = await editor.waitForText(
            (t) => t.includes(DIAGNOSTIC) && t.includes("answer is a decorated name"),
            { timeoutMs: 5000 },
        );
        // The bottom border is right above the line, so the last block is two rows above it.
        const block = findTextCell(named, "answer is a decorated name");
        if (block?.y !== y - 2) throw new Error("the hover is not right above its line");
        await editor.capture("the name under the mouse");

        await moveTo(LINE.length + 4);
        await editor.waitForText((t) => t.includes("git blame feat: add answer") && !t.includes("decorated name"), {
            timeoutMs: 5000,
        });
        await editor.capture("the blame under the mouse");

        // Past the end of the line below: right under the popup the mouse is as close as before, and the hover stays.
        await moveTo(LINE.length + 4, 1);
        const left = await editor.captureFrame();
        if (findTextCell(left, "git blame feat: add answer") === null) throw new Error("the hover closed at once");
        await editor.capture("the hover is still there right after the mouse left");
        await editor.waitForText((t) => !t.includes("git blame feat: add answer"), { timeoutMs: 5000 });
        await editor.capture("after editor.hover.hidingDelay it is gone");

        await moveTo(LINE.indexOf("answer") + 2);
        await editor.waitForText((t) => t.includes(DIAGNOSTIC), { timeoutMs: 5000 });
        await editor.sendKey("z");
        await editor.waitForText((t) => !t.includes(DIAGNOSTIC) && t.includes("zplain line 1"), { timeoutMs: 5000 });
        await editor.capture("a key closes it");
    },
});
