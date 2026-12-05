import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { findTextCell } from "../helpers/frame.ts";
import {
    acceptKotlinFirstRun,
    KOTLIN_ID,
    KOTLIN_JAVA_HOME,
    KOTLIN_SETTINGS,
    kotlinToolsMissing,
    TYPE_MISMATCH,
    writeKotlinProject,
} from "../helpers/kotlinFixture.ts";

import { defineScenario, palette, type ScenarioDriver } from "./framework.ts";

// Kotlin from the marketplace: the REAL stock fwcd.kotlin installed by id, its kotlin-language-server and
// kotlin-debug-adapter given through settings (the extension's own download hangs on Node.js 26, the registry readme's
// workaround), the project resolved by the machine's Gradle on the JDK. The demo covers the spec: the first-run question,
// highlighting, a type error in Problems, hover, completion, F12 into another file and the debugger stopped on a
// breakpoint with the locals in VARIABLES.

const projectRoot = join(tmpdir(), "diode-scenario-kotlin");
const mainFile = join(projectRoot, "src", "main", "kotlin", "demo", "Main.kt");

async function goToLine(editor: ScenarioDriver, line: number): Promise<void> {
    await editor.sendKey("Ctrl+g");
    await editor.waitForNode("#quickInput");
    await editor.sendText(String(line));
    await editor.sendKey("Enter");
    await editor.waitForText((t) => t.includes(`Ln ${String(line)}, Col 1`));
}

export default defineScenario({
    name: "kotlin",
    title: "Kotlin from the marketplace: type error, hover, completion, go to definition, debugger",
    open: [projectRoot, mainFile],
    installVsix: [KOTLIN_ID],
    network: true,
    requires: kotlinToolsMissing,
    settings: KOTLIN_SETTINGS,
    cols: 140,
    rows: 40,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    // Gradle resolves the project, the compiler indexes it, Gradle builds it for the debugger, two JVMs.
    timeoutMs: 900_000,
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeKotlinProject(projectRoot);
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("Ok, continue"), { timeoutMs: 60_000 });
        await editor.capture("first-run");
        await acceptKotlinFirstRun(editor);

        // TYPE_MISMATCH alone: `println` resolved from the stdlib of the Gradle classpath.
        await palette(editor, "View: Toggle Problems (Errors, Warnings, Infos)");
        await editor.waitForText((t) => t.includes(TYPE_MISMATCH) && !t.includes("UNRESOLVED_REFERENCE"), {
            timeoutMs: 420_000,
            intervalMs: 1000,
        });
        await editor.capture("diagnostics");

        // The caret inside `greet` of `greeter.greet()` → its signature under the error.
        await palette(editor, "View: Focus Active Editor Group");
        await goToLine(editor, 5);
        await editor.sendKey("End");
        for (let i = 0; i < 3; i++) await editor.sendKey("ArrowLeft");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("fun greet(): String"), { timeoutMs: 60_000 });
        await editor.capture("hover");
        await editor.sendKey("Escape");

        // Key by key on a new line: `greeter.gr` offers `greet()`.
        await goToLine(editor, 6);
        await editor.sendKey("End");
        await editor.sendKey("Enter");
        for (const char of "greeter.gr") await editor.sendKey(char);
        await editor.waitForNode("#suggestWidget", { timeoutMs: 60_000 });
        await editor.waitForText((t) => t.includes("fun greet(): String"), { timeoutMs: 30_000 });
        await editor.capture("completion");
        await editor.sendKey("Escape");
        // Delete Line through its chord: Ctrl+Shift+K is Ctrl+K in a legacy terminal.
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+K");

        // F12 on `Greeter` (line 4) opens Greeter.kt on the class.
        await goToLine(editor, 4);
        await editor.sendKey("End");
        for (let i = 0; i < '("Kotlin")'.length + 2; i++) await editor.sendKey("ArrowLeft");
        await editor.sendKey("F12");
        await editor.waitForText((t) => t.includes("class Greeter(private val name: String)"), { timeoutMs: 60_000 });
        await editor.capture("definition");
        await editor.sendKey("Ctrl+W");

        // `Int` → `String` fixes the error; the debug adapter runs the compiled classes, so Gradle builds them.
        await goToLine(editor, 5);
        await editor.sendKey("End");
        for (let i = 0; i < " = greeter.greet()".length; i++) await editor.sendKey("ArrowLeft");
        for (let i = 0; i < "Int".length; i++) await editor.sendKey("Shift+ArrowLeft");
        await editor.sendText("String");
        await editor.sendKey("Ctrl+S");
        // Saved text, not cleared Problems: an edit while the server re-indexes symbols can go unlinted until the next one.
        await editor.waitForText((t) => t.includes("val message: String") && t.includes("Main.kt ×"), {
            timeoutMs: 30_000,
        });
        execFileSync("gradle", ["-q", "classes"], {
            cwd: projectRoot,
            env: { ...process.env, ...(KOTLIN_JAVA_HOME !== undefined ? { JAVA_HOME: KOTLIN_JAVA_HOME } : {}) },
            stdio: "pipe",
            timeout: 300_000,
        });

        // A breakpoint on `println(message)`, Debug from the code lens above main().
        await goToLine(editor, 6);
        await editor.sendKey("F9");
        const lens = findTextCell(await editor.waitForText((t) => t.includes("Run | Debug")), "Run | Debug");
        if (lens === null) throw new Error("no Run | Debug code lens above main()");
        await editor.click(lens.x + "Run | ".length, lens.y);
        await editor.waitForText((t) => t.includes("PAUSED ON BREAKPOINT") && t.includes('message: "Hello'), {
            timeoutMs: 180_000,
        });
        await editor.capture("debugger");
    },
});
