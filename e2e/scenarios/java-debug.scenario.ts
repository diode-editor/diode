import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { APP_JAVA_PATH, JAVA_ID } from "../../src/TestUtils/javaFixture.ts";
import { findTextCell, frameLine } from "../helpers/frame.ts";
import { JAVA_DEBUG_ID, jdkMissing, writeJavaDebugProject } from "../helpers/javaDebugFixture.ts";

import { defineScenario, palette } from "./framework.ts";

// Debugger for Java from the marketplace: the REAL stock vscjava.vscode-java-debug with redhat.java, whose language
// server hosts the debug server, both installed by id; the program runs on the machine's JDK. The demo covers the
// spec: the Run | Debug code lens above main, F5 without launch.json stops on a breakpoint with the locals in VARIABLES,
// Step Over, the Debug Console evaluates in the paused frame, a conditional breakpoint stops only on its call, and Run
// Java from the editor's Run button menu prints the program's output in the terminal.

const projectRoot = join(tmpdir(), "diode-scenario-java-debug");
const appFile = join(projectRoot, APP_JAVA_PATH);
// Row 2 holds the tab labels and the title buttons, the Run button's ▾ among them.
const TAB_ROW = 2;
const paused = (t: string): boolean => t.includes("App.add(int,int)");

export default defineScenario({
    name: "java-debug",
    title: "Debugger for Java from the marketplace: Run | Debug lens, breakpoints, Step Over, Debug Console, Run Java",
    // Folder first: redhat.java has only `workspaceContains:` activation events.
    open: [projectRoot, appFile],
    installVsix: [JAVA_ID, JAVA_DEBUG_ID],
    network: true,
    requires: jdkMissing,
    // Otherwise the telemetry consent toast covers the right side of the editor.
    settings: { "redhat.telemetry.enabled": false },
    cols: 140,
    rows: 40,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    // Installing the 139 MB redhat.java, importing the Maven project, two JVMs and the debuggee.
    timeoutMs: 900_000,
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeJavaDebugProject(projectRoot);
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("Run | Debug"), { timeoutMs: 420_000 });
        await editor.capture("code-lens");

        // F9 on `int total = a + b;` (line 5); F5 with no launch.json debugs the main class.
        for (let i = 0; i < 4; i++) await editor.sendKey("ArrowDown");
        await editor.sendKey("F9");
        await editor.sendKey("F5");
        await editor.waitForText((t) => paused(t) && t.includes("a: 0") && t.includes("b: 0"), { timeoutMs: 120_000 });
        await editor.capture("breakpoint");

        await editor.sendKey("F10");
        await editor.waitForText((t) => t.includes("total: 0"), { timeoutMs: 30_000 });
        await editor.capture("step-over");

        await palette(editor, "Debug: Focus on Debug Console View");
        await editor.sendText("total + 40");
        await editor.sendKey("Enter");
        // The result alone on its console row, between the panel's frame lines.
        await editor.waitForText((t) => /│\s*40\s*│\s*$/m.test(t), { timeoutMs: 30_000 });
        await editor.capture("debug-console");

        await editor.sendKey("Shift+F5");
        await editor.waitForText((t) => !paused(t), { timeoutMs: 30_000 });

        // The plain breakpoint off, a conditional one on the same line: add() stops only for b == 3.
        // The caret followed Step Over to line 6: back to line 5 first.
        await palette(editor, "View: Focus Active Editor Group");
        await editor.sendKey("Ctrl+g");
        await editor.waitForNode("#quickInput");
        await editor.sendText("5");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Ln 5, Col 1"));
        await editor.sendKey("F9");
        await palette(editor, "Debug: Add Conditional Breakpoint...");
        await editor.waitForText((t) => t.includes("Break when expression evaluates to true"));
        await editor.sendText("b == 3");
        await editor.sendKey("Enter");
        await editor.sendKey("F5");
        await editor.waitForText((t) => paused(t) && t.includes("a: 3") && t.includes("b: 3"), { timeoutMs: 120_000 });
        await editor.capture("conditional-breakpoint");
        await editor.sendKey("Shift+F5");
        await editor.waitForText((t) => !paused(t), { timeoutMs: 30_000 });

        // Run Java from the Run button's ▾: no debugger, the breakpoint is ignored, the output lands in the terminal.
        const shown = await editor.waitForText((t) => (t.split("\n")[TAB_ROW] ?? "").includes("▾"));
        await editor.click(frameLine(shown, TAB_ROW).indexOf("▾"), TAB_ROW);
        await editor.waitForText((t) => t.includes("Run Java") && t.includes("Debug Java"));
        await editor.capture("run-menu");
        const runItem = findTextCell(await editor.captureFrame(), "Run Java");
        if (runItem === null) throw new Error("Run Java is not in the Run button menu");
        await editor.click(runItem.x, runItem.y);
        // The run session's toolbar and the "Resolving launch configuration..." progress toast go away once it ends.
        await editor.waitForText(
            (t) => t.includes("sum = 10") && !t.includes("Restart") && !t.includes("Resolving launch configuration"),
            { timeoutMs: 120_000 },
        );
        await editor.capture("run-java");
    },
});
