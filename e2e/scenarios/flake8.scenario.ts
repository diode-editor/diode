import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FLAKE8_ID, FLAKE8_UNUSED_IMPORT, writeFlake8Project } from "../helpers/flake8Fixture.ts";
import { pythonMissing } from "../helpers/pythonMissing.ts";

import { defineScenario, palette } from "./framework.ts";

// Flake8 from the marketplace: the REAL stock ms-python.flake8 (a universal vsix with flake8 inside) is installed by
// id with ms-python.python, which picks the machine's python3. The demo covers the spec: the unused import as F401
// in Problems, `flake8.args: ["--ignore=F401"]` written to the workspace settings live removes it, a `.flake8` with
// `max-line-length` in the root takes effect once Flake8: Restart Server lints the file again.

const projectRoot = join(tmpdir(), "diode-scenario-flake8");
const app = join(projectRoot, "app.py");

export default defineScenario({
    name: "flake8",
    title: "Flake8 from the marketplace: F401, flake8.args, .flake8 max-line-length, Restart Server",
    open: [projectRoot, app],
    installVsix: [FLAKE8_ID],
    network: true,
    requires: pythonMissing,
    cols: 130,
    rows: 30,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeFlake8Project(projectRoot);
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("import os"));
        await palette(editor, "View: Toggle Problems");
        await editor.waitForText((t) => t.includes(FLAKE8_UNUSED_IMPORT) && t.includes("Flake8(F401)"), {
            timeoutMs: 180_000,
        });
        await editor.capture("unused-import");

        // flake8.args in the workspace settings: the server restarts on the change, F401 is gone.
        mkdirSync(join(projectRoot, ".diode"), { recursive: true });
        writeFileSync(join(projectRoot, ".diode", "settings.json"), '{ "flake8.args": ["--ignore=F401"] }\n');
        await editor.waitForText(
            (t) => !t.includes(FLAKE8_UNUSED_IMPORT) && t.includes("No problems have been detected"),
            {
                timeoutMs: 60_000,
            },
        );
        await editor.capture("ignore-f401");

        // .flake8 in the root, Flake8: Restart Server: the restarted server lints the open file again (nothing else
        // would before a save), and the 58-character line is now too long.
        writeFileSync(join(projectRoot, ".flake8"), "[flake8]\nmax-line-length = 40\n");
        await palette(editor, "Flake8: Restart Server");
        await editor.waitForText((t) => t.includes("line too long (58 > 40 characters)"), { timeoutMs: 60_000 });
        await editor.capture("max-line-length-after-restart");
    },
});
