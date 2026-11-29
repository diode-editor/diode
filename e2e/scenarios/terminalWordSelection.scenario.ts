import type { GridSnapshot } from "@tuidom/core/rendering/gridSnapshot";

import { dumpFrame, findTextCell } from "../helpers/frame.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, repoRoot, type ScenarioDriver } from "./framework.ts";

function waitForFrame(
    editor: ScenarioDriver,
    predicate: (frame: GridSnapshot) => boolean,
    what: string,
): Promise<GridSnapshot> {
    return waitUntil(() => editor.captureFrame(), predicate, {
        describe: what,
        diagnose: (frame) => dumpFrame(frame as GridSnapshot),
    });
}

/**
 * `count` clicks on one cell as ONE burst, the way a user's multi-click reaches the terminal: the presses are pipelined
 * over the inspector socket instead of waiting for each round trip. The editor counts a series by its own clock
 * (300 ms between presses); awaited one by one, six round trips through a loaded CI worker could stretch a gap past
 * that and start the series over. Returns the burst's wall time for the diagnostics.
 */
async function clickSeries(editor: ScenarioDriver, x: number, y: number, count: number): Promise<number> {
    const started = Date.now();
    const sends: Promise<void>[] = [];
    for (let i = 0; i < count; i++) {
        sends.push(editor.sendMouse({ action: "press", button: "left", x, y }));
        sends.push(editor.sendMouse({ action: "release", button: "left", x, y }));
    }
    await Promise.all(sends);
    return Date.now() - started;
}

const LINE = "some/path/file.ts other";
const WORD = "some/path/file.ts";

export default defineScenario({
    name: "terminal-word-selection",
    title: "Integrated terminal: a double click selects a word, a triple click the line, Ctrl+C copies, Ctrl+V pastes",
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
        await editor.sendKey("Alt+V");
        await editor.waitForText((t) => t.includes("Command Palette"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("File: Save"));
        await editor.sendText("Toggle Terminal");
        await editor.waitForText((t) => t.includes("Toggle Terminal"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("TERMINAL"));
        // A prompt: a terminal row ending in `$` or `❯` before the panel's frame. Not the cwd's basename: the user's rc
        // overrides our PS1 (CI's bashrc: `runner@…:/…/diode$`), and a long worktree path wraps the basename.
        await editor.waitForText((t) => /[$❯]\s*│\s*$/mu.test(t));

        // The empty quotes split the line in the command echo: whole, it exists only in the output.
        await editor.sendText(`printf '%s\\n' "some/path/""file.ts other"`);
        await editor.sendKey("Enter");
        const printed = await editor.waitForText((t) => t.includes(LINE));
        const line = findTextCell(printed, LINE);
        if (line === null) throw new Error("the output is not on screen");
        const bg = (frame: GridSnapshot, x: number): number => frame.cells[line.y * frame.cols + x].bg;
        const plainBg = bg(printed, line.x);
        // The text dump shows no background: which cells of the output line are selected, `#` per cell.
        const selectionMask = (frame: GridSnapshot): string =>
            Array.from({ length: LINE.length }, (_, i) => (bg(frame, line.x + i) === plainBg ? "." : "#")).join("");

        // A double click on `file`: the default separators keep the path one word, the space ends it.
        const file = line.x + "some/path/".length;
        await clickSeries(editor, file, line.y, 2);
        const word = await waitForFrame(
            editor,
            (frame) => bg(frame, line.x) !== plainBg && bg(frame, line.x + WORD.length - 1) !== plainBg,
            "the word selected",
        );
        if (bg(word, line.x + WORD.length) !== plainBg) throw new Error("the word selection runs past the space");
        await editor.capture("word");

        // A triple click: the whole line. A fresh series, not a third click after the capture: the capture takes
        // longer than the 300 ms click-series threshold, and a late third click starts the series over.
        const tripleMs = await clickSeries(editor, file, line.y, 3);
        await waitUntil(() => editor.captureFrame(), (frame) => bg(frame, line.x + LINE.length - 1) !== plainBg, {
            describe: "the line selected",
            diagnose: (frame) =>
                `triple click sent in ${String(tripleMs)} ms; selected cells of "${LINE}": ${selectionMask(frame as GridSnapshot)}\n` +
                dumpFrame(frame as GridSnapshot),
        });
        await editor.capture("line");

        // A double click on `other`, Ctrl+C: the word, not SIGINT.
        const other = line.x + LINE.length - 2;
        await clickSeries(editor, other, line.y, 2);
        await waitForFrame(
            editor,
            (frame) => bg(frame, line.x) === plainBg && bg(frame, other) !== plainBg,
            "the other word selected",
        );
        await editor.sendKey("Ctrl+C");
        await waitForFrame(editor, (frame) => bg(frame, other) === plainBg, "the selection to clear");

        // Paste into a new untitled file. Alt+V would go to the shell: F1 opens the palette.
        await editor.sendKey("F1");
        await editor.waitForText((t) => t.includes("File: Save"));
        await editor.sendText("File: New Untitled File");
        await editor.waitForText((t) => t.includes("New Untitled File"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Untitled-1"));
        await editor.sendKey("Ctrl+V");
        // Only the word is on the line: blanks up to the group's frame line.
        await editor.waitForText((t) => /1\s+other\s*│?\s*(\n|$)/mu.test(t));
        await editor.capture("pasted");
    },
});
