import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { CSPELL_ID, writeCSpellProject } from "../helpers/cspellFixture.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, palette } from "./framework.ts";

// Code Spell Checker from the marketplace: the REAL stock streetsidesoftware.code-spell-checker is installed by id.
// The demo covers the spec: the undercurl on misspelled words of a `.ts` comment and string, the Spell Checker panel
// trees, a quick fix replacing a word, Add to workspace settings, and Disable Spell Checking For Workspace.

const projectRoot = join(tmpdir(), "diode-scenario-code-spell-checker");

function hasUndercurl(frame: { readonly cells: readonly { readonly style: number }[] }): boolean {
    return frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0);
}

export default defineScenario({
    name: "code-spell-checker",
    title: "Code Spell Checker from the marketplace: undercurl, issue trees, quick fixes, disable for the workspace",
    open: [projectRoot, join(projectRoot, "src", "greet.ts")],
    installVsix: [CSPELL_ID],
    network: true,
    cols: 130,
    rows: 30,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeCSpellProject(projectRoot);
        return Promise.resolve();
    },
    async run(editor) {
        await waitUntil(
            () => editor.captureFrame(),
            hasUndercurl,
            { describe: "undercurl squiggle from CSpell", timeoutMs: 120_000, intervalMs: 500 },
        );
        await palette(editor, "Spell: Open Spell Checker Issues Panel");
        await editor.waitForText(
            (t) => t.includes('"Calculte": Misspelled word.') && t.includes('"greting": Unknown word.'),
            { timeoutMs: 30_000 },
        );
        await editor.capture("issue-trees");

        // The caret inside `Calculte` (line 1, column 5): the quick fix offers `Calculate` as the preferred replacement.
        await editor.clickNode("EditorElement");
        await editor.sendKey("Ctrl+Home");
        for (let i = 0; i < 4; i++) await editor.sendKey("ArrowRight");
        await editor.sendKey("Ctrl+.");
        await editor.waitForText((t) => t.includes("Calculate (preferred)"), { timeoutMs: 20_000 });
        await editor.capture("suggestions");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("// Calculate the greting") && !t.includes('"Calculte"'), {
            timeoutMs: 20_000,
        });

        // `greting` is the last word of line 1.
        await editor.sendKey("End");
        await editor.sendKey("ArrowLeft");
        await editor.sendKey("Ctrl+.");
        await editor.waitForText((t) => t.includes('Add: "greting" to workspace settings'), { timeoutMs: 20_000 });
        await editor.sendText('Add: "greting" to workspace');
        await editor.sendKey("Enter");
        await editor.waitForText((t) => !t.includes('"greting": Unknown word.') && t.includes('"wrld"'), {
            timeoutMs: 20_000,
        });
        await editor.capture("word-added");

        await palette(editor, "Spell: Disable Spell Checking For Workspace");
        await editor.waitForText((t) => t.includes("No issues found."), { timeoutMs: 30_000 });
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => !hasUndercurl(frame),
            { describe: "no undercurl with spell checking disabled", timeoutMs: 30_000, intervalMs: 500 },
        );
        await editor.capture("disabled");
    },
});
