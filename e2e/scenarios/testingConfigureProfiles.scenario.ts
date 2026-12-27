import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// `demo-test-controller`'s Run profile has a `configureHandler`, its Debug one has none: "Test: Configure Test Profiles"
// is in the palette, its picker offers Run only, and the pick calls the extension's handler, which writes to its Output
// channel and shows it.

const workspace = mkdtempSync(join(tmpdir(), "diode-testing-configure-"));
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-test-controller");

export default defineScenario({
    name: "testing-configure-profiles",
    title: "Test: Configure Test Profiles calls the picked profile's configureHandler",
    seedUserData: userData,
    open: [workspace],
    cols: 100,
    rows: 24,
    // The extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    userKeybindings: [{ key: "alt+j", command: "workbench.view.extension.test" }],
    async run(editor) {
        await editor.waitForReady();
        // The view comes with the first controller: from then on the profile is known too.
        await editor.sendKey("Alt+j");
        await editor.waitForText((t) => t.includes("No tests have been found"), { timeoutMs: 20_000 });
        await editor.sendKey("F1");
        await editor.waitForText((t) => t.includes(">"));
        await editor.sendText("Configure Test Profiles");
        await editor.waitForText((t) => t.includes("Test: Configure Test Profiles"));
        await editor.capture("the command is in the palette: a profile has a configureHandler");

        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Select a profile to update") && t.includes("Demo Tests"));
        await editor.capture("the picker: Run under its group's separator, no Debug profile");

        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("configure run"), { timeoutMs: 10_000 });
        await editor.capture("the extension's configureHandler wrote to its Output channel");
    },
});
