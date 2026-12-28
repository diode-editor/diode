import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// `demo-test-controller` has two Run profiles, `Run` (default) and `Run (slow)`: "Test: Select Default Profile" lists them
// with the default checked. The choice reaches the extension (`onDidChangeDefault` writes to its Output channel) and
// Run All Tests goes with the chosen profile.

const workspace = mkdtempSync(join(tmpdir(), "diode-testing-select-default-"));
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-test-controller");

export default defineScenario({
    name: "testing-select-default",
    title: "Test: Select Default Profile changes the profile the tests run with",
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
        writeFileSync(join(workspace, "src", "math.test.js"), `it("adds", () => {});\n`);
    },
    async run(editor) {
        await editor.waitForReady();
        await editor.sendKey("Alt+j");
        await editor.waitForText((t) => t.includes("No tests have been found"), { timeoutMs: 20_000 });
        await editor.sendKey("Alt+k");
        await editor.waitForText((t) => t.includes(" src") && t.includes("No test results yet."));

        await palette(editor, "Test: Select Default Profile");
        await editor.waitForText((t) => t.includes("[✓] Run ") && t.includes("[ ] Run (slow)"));
        await editor.capture("the picker: the controller's Run profiles, the default one checked");

        // No row is active at first.
        await editor.sendKey("ArrowDown");
        await editor.sendKey("Space");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("Space");
        await editor.waitForText((t) => t.includes("[ ] Run ") && t.includes("[✓] Run (slow)"));
        await editor.capture("Run is unchecked, Run (slow) is checked");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => !t.includes("Pick a test profile to use"));

        await palette(editor, "Test: Run All Tests");
        await editor.waitForText((t) => t.includes("1/1"), { timeoutMs: 20_000 });
        await editor.sendKey("Alt+u");
        await editor.waitForText(
            (t) => t.includes("Run: false") && t.includes("Run (slow): true") && t.includes("run with Run (slow)"),
        );
        await editor.capture("the extension was told of both changes and asked to run with Run (slow)");
    },
});
