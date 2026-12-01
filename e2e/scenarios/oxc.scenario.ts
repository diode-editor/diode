import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { npmMissing } from "../helpers/npmProject.ts";
import { OXC_ID, OXC_SETTINGS, writeOxcProject } from "../helpers/oxcFixture.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, palette } from "./framework.ts";

// Oxc from the marketplace: the REAL stock oxc.oxc-vscode is installed by id, oxlint and oxfmt come from the
// project's node_modules. The demo covers the spec: `no-debugger` in Problems, Oxc: Fix all auto-fixable problems
// (file), Format Document through oxfmt, and Oxc: Toggle whether oxlint is enabled clearing the problems.

const projectRoot = join(tmpdir(), "diode-scenario-oxc");
const app = join(projectRoot, "app.js");

export default defineScenario({
    name: "oxc",
    title: "Oxc from the marketplace: oxlint problems, Fix all, oxfmt Format Document, toggle oxlint",
    open: [projectRoot, app],
    installVsix: [OXC_ID],
    network: true,
    requires: npmMissing,
    settings: OXC_SETTINGS,
    cols: 130,
    rows: 26,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeOxcProject(projectRoot);
        return Promise.resolve();
    },
    async run(editor) {
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
            { describe: "undercurl squiggle from oxlint", timeoutMs: 120_000, intervalMs: 500 },
        );
        await palette(editor, "View: Toggle Problems");
        await editor.waitForText(
            (t) => t.includes("statement is not allowed  help: Remove the debugger") && t.includes("eslint(prefer-const)"),
        );
        await editor.capture("diagnostics");

        await palette(editor, "Oxc: Fix all auto-fixable problems (file)");
        await editor.waitForText((t) => t.includes('const greeting = "hi";') && !t.includes("prefer-const"));
        await editor.capture("fix-all");

        await editor.clickNode("EditorElement");
        await palette(editor, "Format Document");
        await editor.waitForText((t) => t.includes("return greeting;"));
        await editor.capture("format-document");

        await palette(editor, "Oxc: Toggle whether oxlint is enabled");
        await editor.waitForText((t) => t.includes("No problems have been detected"));
        await editor.capture("oxlint-disabled");
    },
});
