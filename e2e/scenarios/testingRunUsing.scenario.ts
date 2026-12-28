import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, repoRoot } from "./framework.ts";

// `demo-test-controller` has two Run profiles, `Run` (default) and `Run (slow)`, and a Debug one: a right click on a test
// has "Execute Using Profile...", its picker lists them by group, and `Run (slow)` runs the test with that profile — the
// extension writes the profile it was asked for to its Output channel.

const workspace = mkdtempSync(join(tmpdir(), "diode-testing-run-using-"));
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-test-controller");

const MATH = `it("adds", () => {});
`;

export default defineScenario({
    name: "testing-run-using",
    title: "Execute Using Profile... runs a test with a profile other than the default",
    seedUserData: userData,
    open: [workspace],
    cols: 100,
    rows: 24,
    // The extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    // J, K, U: F/E/S/V/G/H/T are menu bar mnemonics and O is the SS3 prefix.
    userKeybindings: [
        { key: "alt+j", command: "workbench.view.extension.test" },
        { key: "alt+k", command: "demoTests.discover" },
        { key: "alt+u", command: "workbench.action.output.show.extensions.test.demo-test-controller.demo-tests" },
    ],
    async prepare() {
        mkdirSync(join(workspace, "src"), { recursive: true });
        writeFileSync(join(workspace, "src", "math.test.js"), MATH);
    },
    async run(editor) {
        await editor.waitForReady();
        await editor.sendKey("Alt+j");
        await editor.waitForText((t) => t.includes("No tests have been found"), { timeoutMs: 20_000 });
        await editor.sendKey("Alt+k");
        await editor.waitForText((t) => t.includes(" src") && t.includes("No test results yet."));
        // Opening the container again puts the keyboard into the filter; ArrowDown goes on to the first row.
        await editor.sendKey("Alt+j");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("math.test.js"));
        await editor.sendKey("ArrowDown");
        await editor.sendKey("Enter");
        const tree = await editor.waitForText((t) => t.includes(" adds"), { timeoutMs: 10_000 });

        // With the space: the opened file has `it("adds"` higher on the screen.
        const row = findTextCell(tree, " adds");
        if (row === null) throw new Error("adds is not on screen");
        await editor.sendMouse({ x: row.x, y: row.y, button: "right", action: "press" });
        await editor.sendMouse({ x: row.x, y: row.y, button: "right", action: "release" });
        const menu = await editor.waitForText((t) => t.includes("Execute Using Profile..."));
        await editor.capture("the test's menu: Execute Using Profile... under Run Test and Debug Test");

        const item = findTextCell(menu, "Execute Using Profile...");
        if (item === null) throw new Error("Execute Using Profile... is not on screen");
        await editor.click(item.x, item.y);
        await editor.waitForText((t) => t.includes("Pick a test profile to use") && t.includes("Run (slow)"));
        await editor.capture("the picker: Run and Run (slow) under Run, Debug under its own separator");

        await editor.sendKey("ArrowDown");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("adds 10ms"), { timeoutMs: 15_000 });
        // The channel exists since its first line.
        await editor.sendKey("Alt+u");
        await editor.waitForText((t) => t.includes("run with Run (slow)"));
        await editor.capture("the test passed, the extension was asked for Run (slow)");
    },
});
