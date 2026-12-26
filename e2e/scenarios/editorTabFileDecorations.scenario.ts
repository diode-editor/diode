import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { fgAfterText, findTextCell } from "../helpers/frame.ts";

import { defineScenario, repoRoot, type ScenarioDriver } from "./framework.ts";

// `tab-decorations` marks `a.ts` with a yellow `M`: its tab and its Open Editors row show it, `b.ts` has none. The
// extension's command changes the answer to a green `U`, and both places follow without reopening the file.

const workspace = mkdtempSync(join(tmpdir(), "diode-tab-decorations-"));
writeFileSync(join(workspace, "a.ts"), "export const a = 1;\n");
writeFileSync(join(workspace, "b.ts"), "export const b = 2;\n");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-tab-decorations");

async function clickText(editor: ScenarioDriver, text: string): Promise<void> {
    const frame = await editor.waitForText((t) => t.includes(text));
    const cell = findTextCell(frame, text);
    if (cell === null) throw new Error(`"${text}" is not in the frame`);
    await editor.click(cell.x + 1, cell.y);
}

/** The Open Editors row of `a.ts`: the name, then the badge at the right edge. */
function openEditorsRow(badge: string): RegExp {
    return new RegExp(`a\\.ts +${badge} *│`, "u");
}

export default defineScenario({
    name: "editor-tab-file-decorations",
    title: "File decorations on the editor tabs and in Open Editors: a yellow 'M' that turns into a green 'U'",
    seedUserData: userData,
    open: [workspace, join(workspace, "a.ts"), join(workspace, "b.ts")],
    cols: 100,
    rows: 24,
    // Needs the extension host; like other extension scenarios, runs on Linux only.
    skipOn: ["win32", "darwin"],
    async run(editor) {
        await clickText(editor, "⋯");
        await clickText(editor, "EXPLORER");
        await clickText(editor, "Views");
        await clickText(editor, "OPEN EDITORS");
        await editor.waitForNode("#openEditorsList");

        const modified = await editor.waitForText(
            (t) => t.includes("a.ts M ×") && t.includes("b.ts ×") && openEditorsRow("M").test(t),
            { timeoutMs: 20_000 },
        );
        await editor.capture("modified");
        const yellow = fgAfterText(modified, "a.ts M ×");
        if (yellow === fgAfterText(modified, "b.ts ×"))
            throw new Error("the tab of a.ts is not colored by its decoration");

        await editor.sendKey("Ctrl+Alt+U");
        const untracked = await editor.waitForText((t) => t.includes("a.ts U ×") && openEditorsRow("U").test(t));
        if (fgAfterText(untracked, "a.ts U ×") === yellow) throw new Error("the tab of a.ts keeps its old color");
        await editor.capture("untracked");
    },
});
