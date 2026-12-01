import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DEBUGPY_APP, DEBUGPY_ID, DEBUGPY_LAUNCH } from "../helpers/debugpyFixture.ts";
import { pythonMissing } from "../helpers/pythonMissing.ts";

import { defineScenario, palette } from "./framework.ts";

// Python Debugger from the marketplace: the REAL stock ms-python.debugpy (a platform vsix with debugpy inside) is
// installed by id with ms-python.python, which picks the machine's python3. The demo covers the spec: F5 without
// launch.json offers Python Debugger and its configurations, Python Debugger: Debug Python File needs no launch.json,
// then a `debugpy` launch configuration stops on the breakpoint, Step Into / Over / Out walk the CALL STACK with the
// locals in VARIABLES, the Debug Console evaluates in the paused frame, and Continue prints the program's output there.

const projectRoot = join(tmpdir(), "diode-scenario-debugpy");

export default defineScenario({
    name: "debugpy",
    title: "Python Debugger from the marketplace: F5 picker, Debug Python File, launch.json, stepping, Debug Console",
    open: [projectRoot, join(projectRoot, "app.py")],
    installVsix: [DEBUGPY_ID],
    network: true,
    requires: pythonMissing,
    // The glyphs as plain characters the frame text shows.
    settings: { "diode.icons.nerdFont": "off" },
    cols: 140,
    rows: 40,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    timeoutMs: 420_000,
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        mkdirSync(projectRoot, { recursive: true });
        writeFileSync(join(projectRoot, "app.py"), DEBUGPY_APP);
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("result = add(x, y)"));
        await editor.waitForReady();

        // `result = add(x, y)` is line 9.
        for (let i = 0; i < 8; i++) await editor.sendKey("ArrowDown");
        await editor.sendKey("F9");
        await editor.waitForText((t) => t.includes("●  9"));

        // No launch.json: F5 asks for a debugger, then debugpy offers its configurations.
        await editor.sendKey("F5");
        await editor.waitForText((t) => t.includes("Select debugger") && t.includes("Python Debugger"), {
            timeoutMs: 60_000,
        });
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Python File") && t.includes("Remote Attach"), {
            timeoutMs: 60_000,
        });
        await editor.capture("debugpy-configurations");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("main  app.py:9") && t.includes("x: 2") && t.includes("y: 3"), {
            timeoutMs: 120_000,
        });
        await editor.capture("f5-without-launch-json");
        await editor.sendKey("Shift+F5");
        await editor.waitForText((t) => !t.includes("main  app.py:9"), { timeoutMs: 30_000 });

        // Python Debugger: Debug Python File — the current file, in the integrated terminal.
        await palette(editor, "Python Debugger: Python Debugger: Debug Python File");
        await editor.waitForText((t) => t.includes("main  app.py:9") && t.includes("Python Debug Console"), {
            timeoutMs: 60_000,
        });
        await editor.capture("debug-python-file");
        await editor.sendKey("Shift+F5");
        await editor.waitForText((t) => !t.includes("main  app.py:9"), { timeoutMs: 30_000 });

        // A `debugpy` launch configuration appears in Run and Debug as soon as launch.json is written.
        mkdirSync(join(projectRoot, ".diode"), { recursive: true });
        writeFileSync(join(projectRoot, ".diode", "launch.json"), JSON.stringify(DEBUGPY_LAUNCH, null, 4) + "\n");
        await editor.waitForText((t) => t.includes("Run app"), { timeoutMs: 30_000 });
        await editor.sendKey("F5");
        await editor.waitForText((t) => t.includes("main  app.py:9") && t.includes("x: 2"), { timeoutMs: 60_000 });

        // Each stop loads the top frame first and the rest ~420 ms later, showing the previous stop's frames below it
        // meanwhile, as upstream: wait for the whole stack (no "Load More") before the shot.
        const wholeStack = (t: string): boolean => !t.includes("More Stack Frames");
        await editor.sendKey("F11");
        await editor.waitForText(
            (t) =>
                t.includes("add  app.py:2") &&
                t.includes("main  app.py:9") &&
                t.includes("a: 2") &&
                t.includes("b: 3") &&
                wholeStack(t),
            { timeoutMs: 30_000 },
        );
        await editor.capture("step-into");
        await editor.sendKey("F10");
        await editor.waitForText((t) => t.includes("add  app.py:3") && t.includes("total: 5"), { timeoutMs: 30_000 });
        await editor.sendKey("Shift+F11");
        await editor.waitForText(
            (t) =>
                t.includes("main  app.py:9") &&
                t.includes("(return) add: 5") &&
                !t.includes("add  app.py") &&
                wholeStack(t),
            { timeoutMs: 30_000 },
        );
        await editor.capture("step-out");

        await palette(editor, "Debug: Focus on Debug Console View");
        await editor.sendText("x * 10 + y");
        await editor.sendKey("Enter");
        // The result alone on its console row, between the panel's frame lines.
        await editor.waitForText((t) => /│\s*23\s*│\s*$/m.test(t), { timeoutMs: 30_000 });
        await editor.capture("debug-console");

        // Continue: the program runs to the end, its print goes to the Debug Console (`internalConsole`), the debug
        // toolbar goes away with the session.
        await editor.sendKey("F5");
        await editor.waitForText((t) => /│\s*result 5\s*│\s*$/m.test(t) && !t.includes("■ Stop"), {
            timeoutMs: 30_000,
        });
        await editor.capture("program-output");
    },
});
