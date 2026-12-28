import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, repoRoot } from "./framework.ts";

// `demo-test-controller` has two Run profiles, `Run` (default, configurable) and `Run (slow)`, and one Debug: only Run
// Tests has an arrow in the Test Explorer's title. Its menu runs the tests with the slow profile, which the extension
// writes to its Output channel, and leads to Select Default Profile and Configure Test Profiles.

const workspace = mkdtempSync(join(tmpdir(), "diode-testing-profiles-dropdown-"));
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-test-controller");

export default defineScenario({
    name: "testing-profiles-dropdown",
    title: "Testing View: the dropdown of Run Tests runs the tests with a picked profile",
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
        const click = async (text: string): Promise<void> => {
            const cell = findTextCell(await editor.captureFrame(), text);
            if (cell === null) throw new Error(`"${text}" is not on screen`);
            await editor.click(cell.x, cell.y);
        };
        await editor.waitForReady();
        await editor.sendKey("Alt+j");
        await editor.waitForText((t) => t.includes("No tests have been found"), { timeoutMs: 20_000 });
        await editor.sendKey("Alt+k");
        await editor.waitForText((t) => t.includes(" src") && t.includes("▾"));
        await editor.capture("Run Tests has an arrow, Debug Tests with its only profile has none");

        await click("▾");
        await editor.waitForText((t) => t.includes("Run (Default)") && t.includes("Configure Test Profiles"));
        await editor.capture("the menu: the controller's Run profiles, then the two commands");

        await click("Run (slow)");
        await editor.waitForText((t) => t.includes("1/1"), { timeoutMs: 20_000 });
        await editor.sendKey("Alt+u");
        await editor.waitForText((t) => t.includes("run with Run (slow)"));
        await editor.capture("the extension was asked to run with Run (slow)");

        await click("▾");
        await editor.waitForText((t) => t.includes("Select Default Profile"));
        await click("Select Default Profile");
        await editor.waitForText((t) => t.includes("[✓] Run ") && t.includes("[ ] Run (slow)"));
        await editor.capture("Select Default Profile opens at the Run profiles");
    },
});
