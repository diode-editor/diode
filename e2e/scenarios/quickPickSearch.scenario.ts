import { resolve } from "node:path";

import { defineScenario, repoRoot, type ScenarioDriver } from "./framework.ts";

// `showQuickPick` with `matchOnDescription`/`matchOnDetail`, `alwaysShow` and `prompt`: the extension asks
// for a branch the way `git checkout` pickers do, searching the description too. `dev` has both a description and
// a detail: the detail is the second line of its row.

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-quick-input-probe");

async function retype(editor: ScenarioDriver, previous: string, next: string): Promise<void> {
    for (let i = 0; i < previous.length; i++) await editor.sendKey("Backspace");
    await editor.sendText(next);
}

export default defineScenario({
    name: "quick-pick-search",
    title: "showQuickPick searches descriptions and details, draws the detail on a second line, keeps alwaysShow items, shows the prompt",
    seedUserData: userData,
    open: [repoRoot, sampleFile],
    cols: 100,
    rows: 30,
    // Linux only: the extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("Diode Probe"), { timeoutMs: 30000 });

        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Pick Branch");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Pick a branch") && /dev +local │.*\n.*│ feature work/.test(t), {
            timeoutMs: 20000,
        });
        await editor.capture("prompt");

        // `dev` is always shown: it stays under every query.
        await editor.sendText("origin");
        await editor.waitForText((t) => t.includes("origin/main") && t.includes("feature work"));
        await editor.capture("by-description");

        await retype(editor, "origin", "feature");
        await editor.waitForText((t) => t.includes("feature work") && !t.includes("origin/main"));
        await editor.capture("by-detail");

        await retype(editor, "feature", "zzz");
        await editor.waitForText((t) => t.includes("feature work") && !t.includes("origin/main"));
        await editor.capture("always-show");

        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Branch: dev"), { timeoutMs: 20000 });
    },
});
