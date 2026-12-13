import { resolve } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";
import type { GridSnapshot } from "@tuidom/core/rendering/gridSnapshot";

import { frameLine } from "../helpers/frame.ts";
import { defineScenario, repoRoot } from "./framework.ts";


const sampleFile = resolve(repoRoot, "e2e", "fixtures", "completion.txt");

function count(haystack: string, needle: string): number {
    return haystack.split(needle).length - 1;
}

/** Per character of each `needle` on the frame: `H` bold (a match highlight), `.` plain. */
function boldMarks(frame: GridSnapshot, needle: string): string[] {
    const marks: string[] = [];
    for (let y = 0; y < frame.rows; y++) {
        const x = frameLine(frame, y).indexOf(needle);
        if (x < 0) continue;
        let row = "";
        for (let i = 0; i < needle.length; i++) {
            row += (frame.cells[y * frame.cols + x + i].style & StyleFlags.Bold) !== 0 ? "H" : ".";
        }
        marks.push(row);
    }
    return marks;
}

export default defineScenario({
    name: "completion",
    title: "Auto-suggest popup (editor keeps focus)",
    open: [repoRoot, sampleFile],
    cols: 100,
    rows: 24,
    async run(editor) {
        await editor.waitForText((t) => t.includes("insert_final_newline"));
        await editor.capture("editor");

        await editor.sendKey("ArrowDown");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("i");
        await editor.sendKey("n");
        await editor.sendKey("d");

        // The popup repeats "indent_style" (editor line 0 + the suggestion row): >= 2 means the list is open.
        await editor.waitForText((t) => count(t, "indent_style") >= 2, { timeoutMs: 2000 });
        await editor.capture("suggest");

        // VS Code's fuzzy filter: `ifn` finds insert_final_newline, the indent_* words drop out.
        await editor.sendKey("Escape");
        for (let i = 0; i < 3; i++) await editor.sendKey("Backspace");
        for (const char of "ifn") await editor.sendKey(char);
        const frame = await editor.waitForText(
            (t) => count(t, "insert_final_newline") >= 2 && count(t, "indent_style") === 1,
            { timeoutMs: 2000 },
        );
        // The popup row highlights the matched characters (upstream `createMatches`), the editor line does not.
        // The graceful scorer forgives the swapped `ifn` as `inf`: `in` of insert and `f` of final.
        const marks = boldMarks(frame, "insert_final_newline");
        if (!marks.includes("HH.....H............")) {
            throw new Error(`no highlighted i, n, f in the popup: ${JSON.stringify(marks)}`);
        }
        await editor.capture("fuzzy");
    },
});
