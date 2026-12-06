import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { frameLine, frameToText } from "../helpers/frame.ts";
import {
    GRADLE_HELLO_OUTPUT,
    GRADLE_ID,
    GRADLE_PROJECT_NAME,
    gradleJdkMissing,
    writeGradleProject,
} from "../helpers/gradleFixture.ts";

import { defineScenario, palette, type ScenarioDriver } from "./framework.ts";

// Gradle for Java from the marketplace: the REAL stock vscjava.vscode-gradle installed by id; its Gradle server and
// language server run on the machine's JDK, Gradle comes through the fixture's wrapper. The demo covers the spec: the
// Gradle Projects view with the project's tasks, a task run from the tree's context menu with its output in the
// terminal, Pin Task and Recent Tasks, the Gradle Daemons view, and completion in build.gradle from the language server.

const projectRoot = join(tmpdir(), "diode-scenario-gradle");
/** The sidebar's width: tree rows are looked for left of it, the editor repeats the task names. */
const SIDEBAR_COLS = 30;

function sidebarCell(text: string, needle: string): { x: number; y: number } | null {
    const lines = text.split("\n");
    for (let y = 0; y < lines.length; y++) {
        const x = lines[y].slice(0, SIDEBAR_COLS).indexOf(needle);
        if (x >= 0) return { x, y };
    }
    return null;
}

async function clickRow(editor: ScenarioDriver, needle: string, button: "left" | "right" = "left"): Promise<void> {
    const cell = sidebarCell(frameToText(await editor.captureFrame()), needle);
    if (cell === null) throw new Error(`no "${needle}" row in the sidebar`);
    await editor.sendMouse({ action: "press", button, x: cell.x, y: cell.y });
    await editor.sendMouse({ action: "release", button, x: cell.x, y: cell.y });
}

async function contextMenu(editor: ScenarioDriver, row: string, item: string): Promise<void> {
    await clickRow(editor, row, "right");
    await editor.waitForText((t) => t.includes(item));
    const frame = await editor.captureFrame();
    for (let y = 0; y < frame.rows; y++) {
        const x = frameLine(frame, y).indexOf(`│ ${item} `);
        if (x >= 0) {
            await editor.click(x + 2, y);
            return;
        }
    }
    throw new Error(`no "${item}" in the context menu`);
}

export default defineScenario({
    name: "gradle",
    title: "Gradle for Java from the marketplace: Gradle Projects, Run Task, pins, recent tasks, daemons, completion",
    open: [projectRoot, join(projectRoot, "build.gradle")],
    installVsix: [GRADLE_ID],
    network: true,
    requires: gradleJdkMissing,
    cols: 130,
    rows: 36,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    // A cold run downloads the Gradle distribution and starts the daemon.
    timeoutMs: 600_000,
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeGradleProject(projectRoot);
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForReady();
        await palette(editor, "View: Show Gradle");
        await editor.waitForText((t) => t.includes(GRADLE_PROJECT_NAME) && t.includes("Dependencies"), {
            timeoutMs: 300_000,
        });
        await clickRow(editor, "Tasks");
        await editor.waitForText((t) => t.includes("build setup") && t.includes("verification"));
        await clickRow(editor, "demo");
        await editor.waitForText((t) => sidebarCell(t, "hello") !== null);
        await editor.capture("projects");

        await contextMenu(editor, "hello", "Run Task");
        await editor.waitForText((t) => t.includes(GRADLE_HELLO_OUTPUT) && t.includes("BUILD SUCCESSFUL"), {
            timeoutMs: 120_000,
        });
        await editor.capture("run-task");

        // BUILD SUCCESSFUL can reach the terminal before the extension turns the row back to idle: until then its
        // Restart Task and Cancel Task cover the label in the narrow sidebar.
        await editor.waitForText((t) => sidebarCell(t, "hello") !== null);
        await contextMenu(editor, "hello", "Pin Task");
        await editor.waitForText((t) => t.includes("Pinned Tasks"));
        await clickRow(editor, "RECENT TASKS");
        await editor.waitForText((t) => t.includes("hello (0)"));
        await editor.capture("pinned-and-recent");

        await clickRow(editor, "GRADLE DAEMONS");
        await editor.waitForText((t) => /\d+ (IDLE|BUSY)/.test(t), { timeoutMs: 60_000 });
        await editor.capture("daemons");

        // Completion in build.gradle from the Gradle language server: Project's methods, filtered by the word.
        await palette(editor, "View: Focus Active Editor Group");
        await editor.sendKey("Ctrl+End");
        // Key by key, as a user types: one `sendText` arrives as a single input and opens no popup.
        for (const key of ["d", "e", "p"]) await editor.sendKey(key);
        await editor.waitForText((t) => t.includes("dependencies(Closure c)"), { timeoutMs: 60_000 });
        await editor.capture("completion");
    },
});
