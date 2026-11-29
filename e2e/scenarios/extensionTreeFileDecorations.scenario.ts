import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import type { GridSnapshot } from "@tuidom/core/rendering/gridSnapshot";

import { findTextCell, frameLine } from "../helpers/frame.ts";

import { defineScenario, repoRoot, type ScenarioDriver } from "./framework.ts";

// `tree-decorations` is shaped like Maven for Java's Dependencies: the rows of its tree carry a `resourceUri` whose
// `query` marks a conflict or a duplicate, and its pull-only file decoration provider answers by the query. The rows
// get a yellow `C` and a dimmed `D` at the right edge, as in the Explorer; the conflict propagates, so the expanded
// folder above it shows "●".

const workspace = mkdtempSync(join(tmpdir(), "diode-tree-decorations-"));
writeFileSync(join(workspace, "README.md"), "# demo\n");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-tree-decorations");

function rowFor(text: string, name: string): string | undefined {
    return text.split("\n").find((line) => line.includes(name));
}

/** What follows the label to the sidebar's border: the description and the badge. */
function afterLabel(text: string, name: string): string {
    const row = rowFor(text, name) ?? "";
    return row
        .slice(row.indexOf(name) + name.length)
        .split("│")[0]
        .trim();
}

function badgeFg(frame: GridSnapshot, text: string, name: string): number {
    const y = text.split("\n").findIndex((line) => line.includes(name));
    const line = text.split("\n")[y] ?? "";
    // The badge is the last character before the sidebar's right border.
    const row = line.slice(0, line.indexOf("│", line.indexOf(name))).trimEnd();
    return frame.cells[y * frame.cols + row.length - 1].fg;
}

async function clickText(editor: ScenarioDriver, needle: string): Promise<void> {
    const frame = await editor.waitForText((t) => t.includes(needle));
    const cell = findTextCell(frame, needle);
    if (cell === null) throw new Error(`"${needle}" is not on screen`);
    await editor.click(cell.x, cell.y);
}

export default defineScenario({
    name: "extension-tree-file-decorations",
    title: "Extension tree rows with a resourceUri get file decorations: 'C' and 'D' at the edge, '●' on the folder",
    seedUserData: userData,
    open: [workspace],
    cols: 100,
    rows: 30,
    // Needs the extension host; like other extension scenarios, runs on Linux only.
    skipOn: ["win32", "darwin"],
    async run(editor) {
        // A foreign section in Explorer starts collapsed, as upstream.
        await clickText(editor, "DEPENDENCIES");
        const frame = await editor.waitForText(
            (t) =>
                afterLabel(t, "codec:1.11").endsWith("C") &&
                afterLabel(t, "core:4.4") === "D" &&
                afterLabel(t, "httpclient") === "●",
            { timeoutMs: 20_000 },
        );
        const text = Array.from({ length: frame.rows }, (_, y) => frameLine(frame, y)).join("\n");
        if (afterLabel(text, "logging:1.2") !== "") {
            throw new Error(`a row without a conflict or a duplicate has no badge:\n${text}`);
        }
        if (!afterLabel(text, "codec:1.11").startsWith("omitted")) {
            throw new Error(`the description stays beside the badge:\n${text}`);
        }
        if (badgeFg(frame, text, "codec:1.11") === badgeFg(frame, text, "core:4.4")) {
            throw new Error("C and D are drawn in their own colors");
        }
        await editor.capture("decorated");
    },
});
