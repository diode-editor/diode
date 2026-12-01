import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
    MYPY_ASSIGNMENT_ERROR,
    MYPY_ID,
    MYPY_SETTINGS,
    pythonMissing,
    writeMypyProject,
} from "../helpers/mypyFixture.ts";
import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, type ScenarioDriver } from "./framework.ts";

// Mypy Type Checker from the marketplace: the REAL stock ms-python.mypy-type-checker (a universal vsix with mypy
// inside) is installed by id with ms-python.python, which picks the machine's python3. The demo covers the spec: the
// assignment error as an undercurl with mypy's message on hover, `reportingScope: workspace` (a file that was never
// opened in Problems), `mypy-type-checker.args: ["--strict"]` (an untyped def is an error), and Mypy: Restart Server
// (its log in Output).

const projectRoot = join(tmpdir(), "diode-scenario-mypy");
const typed = join(projectRoot, "typed.py");
/** The extension's log line when Mypy: Restart Server stops the running server. */
const RESTART_LINE = "Server: Stop requested";

async function palette(editor: ScenarioDriver, command: string): Promise<void> {
    await editor.sendKey("F1");
    await editor.waitForNode("#quickInput");
    await editor.sendText(command);
    await editor.waitForText((t) => t.includes(command));
    await editor.sendKey("Enter");
}

export default defineScenario({
    name: "mypy",
    title: "Mypy Type Checker from the marketplace: undercurl and hover, workspace scope, --strict, Restart Server",
    open: [projectRoot, typed],
    installVsix: [MYPY_ID],
    network: true,
    requires: pythonMissing,
    settings: { ...MYPY_SETTINGS, "mypy-type-checker.args": ["--strict"] },
    cols: 130,
    rows: 30,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeMypyProject(projectRoot);
        // Fine without flags; `--strict` (disallow_untyped_defs) makes it an error.
        writeFileSync(join(projectRoot, "untyped.py"), "def double(n):\n    return n * 2\n");
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes('reply: int = "hi"'));

        // The cursor on "hi", Show Hover: mypy's message for the squiggle.
        for (let i = 0; i < 14; i++) await editor.sendKey("ArrowRight");
        let shown = false;
        for (let attempt = 0; attempt < 90 && !shown; attempt++) {
            await editor.sendKey("Ctrl+k");
            await editor.sendKey("Ctrl+u");
            shown = await editor
                .waitForText((t) => t.includes(MYPY_ASSIGNMENT_ERROR), { timeoutMs: 2_000 })
                .then(() => true)
                .catch(() => false);
        }
        await editor.waitForText((t) => t.includes(MYPY_ASSIGNMENT_ERROR));
        await editor.capture("hover");
        await editor.sendKey("Escape");

        // Problems: the open file, the never opened one (workspace scope) and the untyped def (--strict).
        await palette(editor, "View: Toggle Problems");
        await editor.waitForText(
            (t) =>
                t.includes("unopened.py") &&
                t.includes("untyped.py") &&
                t.includes("Function is missing a type annotation"),
            { timeoutMs: 60_000 },
        );
        await editor.capture("problems");

        // Mypy: Restart Server, then Output → Mypy Type Checker. The OUTPUT tab of the open panel is clicked, so the
        // channel picked by Output: Show is on screen whether or not that command reveals the panel. The trace of
        // the restarted server's diagnostics scrolls the restart out of view (as in VS Code): Find in the log goes
        // back to it, repeated until the line is written.
        await palette(editor, "Mypy: Restart Server");
        await palette(editor, "Output: Show Mypy Type Checker");
        const tab = findTextCell(await editor.captureFrame(), "OUTPUT");
        if (tab === null) throw new Error("no OUTPUT tab in the panel");
        await editor.click(tab.x + 1, tab.y);
        await editor.waitForText((t) => t.includes("[info]"));
        let found = false;
        for (let attempt = 0; attempt < 30 && !found; attempt++) {
            await editor.click(tab.x + 20, tab.y + 4);
            await editor.sendKey("Ctrl+f");
            await editor.sendText(RESTART_LINE);
            await editor.sendKey("Enter");
            await editor.sendKey("Escape");
            found = await editor
                .waitForText((t) => t.includes(RESTART_LINE), { timeoutMs: 1_000 })
                .then(() => true)
                .catch(() => false);
        }
        await editor.waitForText((t) => t.includes(RESTART_LINE) && t.includes("Server State: Stopped"));
        await editor.capture("restart-server");
    },
});
