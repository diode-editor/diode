import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BLACK_ID, BLACK_SETTINGS, pythonMissing, writeBlackProject } from "../helpers/blackFixture.ts";

import { defineScenario, type ScenarioDriver } from "./framework.ts";

// Black Formatter from the marketplace: the REAL stock ms-python.black-formatter (a universal vsix with black inside)
// is installed by id with ms-python.python, which picks the machine's python3. The demo covers the spec: Format
// Document gives black's output, `black-formatter.args` (`--line-length 40` here) changes it, the save formats, and
// Black Formatter: Restart Server restarts the server (its log in Output).

const projectRoot = join(tmpdir(), "diode-scenario-black");
const messy = join(projectRoot, "messy.py");

async function palette(editor: ScenarioDriver, command: string): Promise<void> {
    await editor.sendKey("F1");
    await editor.waitForNode("#quickInput");
    await editor.sendText(command);
    await editor.waitForText((t) => t.includes(command));
    await editor.sendKey("Enter");
}

export default defineScenario({
    name: "black",
    title: "Black Formatter from the marketplace: Format Document, --line-length, format on save, Restart Server",
    open: [projectRoot, messy],
    installVsix: [BLACK_ID],
    network: true,
    requires: pythonMissing,
    settings: { ...BLACK_SETTINGS, "black-formatter.args": ["--line-length", "40"] },
    cols: 130,
    rows: 30,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeBlackProject(projectRoot);
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("values = {  'alpha':1,'beta':2,'gamma':3 }"));
        await editor.capture("messy");

        // Format Document is a no-op until the server registers the formatter: repeat until black's output. With
        // `--line-length 40` the 45-character dict goes one item per line.
        let formatted = false;
        for (let attempt = 0; attempt < 60 && !formatted; attempt++) {
            await palette(editor, "Format Document");
            formatted = await editor
                .waitForText((t) => t.includes('    "alpha": 1,'), { timeoutMs: 3_000 })
                .then(() => true)
                .catch(() => false);
        }
        await editor.waitForText((t) => t.includes('def greet(name, greeting="Hello"):'));
        await editor.capture("format-document");

        // A messy line at the end, Ctrl+S: black formats it on save.
        await editor.sendKey("Ctrl+End");
        await editor.sendText("squares = [ n*n for n in range( 10 ) ]");
        await editor.sendKey("Escape");
        await editor.sendKey("Ctrl+s");
        await editor.waitForText((t) => t.includes("squares = [n * n for n in range(10)]"), { timeoutMs: 30_000 });
        await editor.capture("format-on-save");

        // Black Formatter: Restart Server; Output → Black Formatter shows the restart.
        await palette(editor, "Black Formatter: Restart Server");
        await palette(editor, "Output: Show Black Formatter");
        await editor.waitForText((t) => t.includes("Server restart triggered by: restart command"), {
            timeoutMs: 30_000,
        });
        await editor.capture("restart-server");
    },
});
