import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { npmMissing } from "../helpers/npmProject.ts";
import { STYLELINT_FIXED, STYLELINT_ID, STYLELINT_RULE, writeStylelintProject } from "../helpers/stylelintFixture.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, type ScenarioDriver } from "./framework.ts";

// Stylelint from the marketplace: the REAL stock stylelint.vscode-stylelint is installed by id, the linter and
// stylelint-config-standard come from the project's node_modules. The demo covers the spec: the undercurl with the
// rule id in Problems, Stylelint: Lint All Files (a file that was never opened), Stylelint: Fix all auto-fixable
// Problems, and `source.fixAll.stylelint` on save.

const projectRoot = join(tmpdir(), "diode-scenario-stylelint");
const styles = join(projectRoot, "styles.css");

async function palette(editor: ScenarioDriver, command: string): Promise<void> {
    await editor.sendKey("F1");
    await editor.waitForNode("#quickInput");
    await editor.sendText(command);
    await editor.waitForText((t) => t.includes(command));
    await editor.sendKey("Enter");
}

export default defineScenario({
    name: "stylelint",
    title: "Stylelint from the marketplace: rule id in Problems, Lint All Files, Fix all, fix on save",
    open: [projectRoot, styles],
    installVsix: [STYLELINT_ID],
    network: true,
    requires: npmMissing,
    settings: { "editor.codeActionsOnSave": { "source.fixAll.stylelint": "explicit" } },
    cols: 130,
    rows: 26,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeStylelintProject(projectRoot);
        return Promise.resolve();
    },
    async run(editor) {
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
            { describe: "undercurl squiggle from Stylelint", timeoutMs: 120_000, intervalMs: 500 },
        );
        await palette(editor, "View: Toggle Problems");
        await editor.waitForText((t) => t.includes(`Stylelint(${STYLELINT_RULE})`));
        await editor.capture("diagnostics");

        await palette(editor, "Stylelint: Lint All Files");
        await editor.waitForText((t) => t.includes("unopened.css") && t.includes('Expected "#aabbcc" to be "#abc"'), {
            timeoutMs: 60_000,
        });
        await editor.capture("lint-all-files");

        await palette(editor, "Stylelint: Fix all auto-fixable Problems");
        await editor.waitForText((t) => t.includes("#fff;"));
        await editor.capture("fix-all");

        // Fix on save: Undo brings the violation back into the buffer, Ctrl+S writes Stylelint's fix.
        await editor.clickNode("EditorElement");
        await editor.sendKey("Ctrl+z");
        await editor.waitForText((t) => t.includes("#ffffff;"));
        await editor.sendKey("Ctrl+s");
        await waitUntil(
            () => Promise.resolve(readFileSync(styles, "utf8")),
            (text) => text === STYLELINT_FIXED,
            { describe: "styles.css saved with Stylelint's fix", timeoutMs: 30_000 },
        );
        await editor.waitForText((t) => t.includes("#fff;"));
        await editor.capture("fix-on-save");
    },
});
