import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { frameLine, frameToText } from "../helpers/frame.ts";
import { jdkMissing } from "../helpers/javaDebugFixture.ts";
import {
    CALCULATOR_TEST_PATH,
    JAVA_TEST_FAILURE,
    JAVA_TEST_ID,
    writeJavaTestProject,
} from "../helpers/javaTestFixture.ts";

import { defineScenario, palette } from "./framework.ts";

// Test Runner for Java from the marketplace: the REAL stock vscjava.vscode-java-test, installed by id with the
// redhat.java and vscjava.vscode-java-debug it declares; JUnit 5 comes from Maven Central, the tests run on the machine's
// JDK. The demo covers the spec: the Testing view down to the methods, Run All with the failure after its line and in
// Test Results, the gutter glyph runs one test, Debug Test at Cursor stops on a breakpoint, Go to Test Subject and back.

const projectRoot = join(tmpdir(), "diode-scenario-java-test");
const testFile = join(projectRoot, CALCULATOR_TEST_PATH);
// The codicon of a test not run yet (`run`; a line with several tests gets `run-all`), left of the line numbers.
const RUN_GLYPH = "\u{EB2C}";
// The sidebar's columns: tree rows there, the editor's text to their right.
const SIDEBAR = 30;
const sidebar = (t: string): string =>
    t
        .split("\n")
        .map((l) => l.slice(0, SIDEBAR))
        .join("\n");

/** The editor row showing `needle`. */
function rowOf(text: string, needle: string): number {
    const y = text.split("\n").findIndex((l) => l.includes(needle));
    if (y < 0) throw new Error(`${needle} is not on the frame`);
    return y;
}

export default defineScenario({
    name: "java-test",
    title: "Test Runner for Java from the marketplace: Testing view, Run All, gutter, debug a test, Go to Test",
    // Folder first: the Maven project activates redhat.java through `workspaceContains:pom.xml`.
    open: [projectRoot, testFile],
    installVsix: [JAVA_TEST_ID],
    network: true,
    requires: jdkMissing,
    // Otherwise the telemetry consent toast covers the right side of the editor.
    settings: { "redhat.telemetry.enabled": false },
    cols: 140,
    rows: 40,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    // Installing the 139 MB redhat.java, importing the Maven project with JUnit, the test JVMs.
    timeoutMs: 900_000,
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeJavaTestProject(projectRoot);
        return Promise.resolve();
    },
    async run(editor) {
        // The run glyph beside a test method: the controller exists, and with it the Testing container.
        await editor.waitForText(
            (t) => t.split("\n").some((l) => l.includes("void addsNumbers() {") && l.includes(RUN_GLYPH)),
            {
                timeoutMs: 420_000,
            },
        );
        await editor.capture("gutter");

        // The Testing view: project → package → class → methods, expanded row by row from the keyboard.
        await palette(editor, "View: Show Testing");
        const root = await editor.waitForText((t) => sidebar(t).includes("java-test"), { timeoutMs: 60_000 });
        const rootY = rowOf(sidebar(frameToText(root)), "java-test");
        await editor.click(frameLine(root, rootY).indexOf("java-test"), rootY);
        await editor.waitForText((t) => sidebar(t).includes("demo"), { timeoutMs: 60_000 });
        await editor.sendKey("ArrowDown");
        await editor.sendKey("ArrowRight");
        await editor.waitForText((t) => sidebar(t).includes("Calculator"), { timeoutMs: 60_000 });
        await editor.sendKey("ArrowDown");
        await editor.sendKey("ArrowRight");
        await editor.waitForText((t) => sidebar(t).includes("addsNumbers") && sidebar(t).includes("failsOnPurpose"), {
            timeoutMs: 60_000,
        });
        await editor.capture("testing-view");

        // Run All: 1/2 in the summary, `5 != 6` after the failing assertion, the message in Test Results.
        await palette(editor, "Test: Run All Tests");
        await editor.waitForText((t) => t.includes(JAVA_TEST_FAILURE) && t.includes("1/2"), { timeoutMs: 120_000 });
        await palette(editor, "Test: Show Output");
        await editor.waitForText((t) => t.includes("Expected [6] but was [5]"), { timeoutMs: 30_000 });
        await editor.capture("run-all");

        // The glyph left of line 9's number runs addsNumbers alone.
        await palette(editor, "Test: Clear All Results");
        await editor.waitForText((t) => !t.includes(JAVA_TEST_FAILURE));
        const cleared = await editor.waitForText((t) => t.includes("void addsNumbers() {"));
        const methodY = rowOf(frameToText(cleared), "void addsNumbers() {");
        // The editor's frame starts right after the sidebar's; the glyph sits two cells into it.
        await editor.click(frameLine(cleared, methodY).indexOf("││") + 3, methodY);
        await editor.waitForText((t) => t.includes("1/1"), { timeoutMs: 120_000 });
        await editor.capture("gutter-run");

        // A breakpoint on `int sum = …` (line 10), Debug Test at Cursor: paused in addsNumbers.
        await palette(editor, "View: Focus Active Editor Group");
        await editor.sendKey("Ctrl+g");
        await editor.waitForNode("#quickInput");
        await editor.sendText("10");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Ln 10, Col 1"));
        await editor.sendKey("F9");
        await palette(editor, "Test: Debug Test at Cursor");
        await editor.waitForText((t) => t.includes("PAUSED ON BREAKPOINT") && t.includes("this: CalculatorTest"), {
            timeoutMs: 120_000,
        });
        await editor.capture("debug-test");
        await editor.sendKey("F5");
        await editor.waitForText((t) => !t.includes("PAUSED ON BREAKPOINT"), { timeoutMs: 60_000 });

        // Go to Test Subject opens Calculator.java; Go to Test comes back.
        await palette(editor, "Java: Go to Test Subject");
        await editor.waitForText((t) => t.includes("public class Calculator {"), { timeoutMs: 30_000 });
        await editor.capture("go-to-test-subject");
        await palette(editor, "Java: Go to Test");
        await editor.waitForText((t) => t.includes("class CalculatorTest {"), { timeoutMs: 30_000 });
        await editor.capture("go-to-test");
    },
});
