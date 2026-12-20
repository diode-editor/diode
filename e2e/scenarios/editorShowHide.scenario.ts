import { resolve } from "node:path";

import { defineScenario, repoRoot, type ScenarioDriver } from "./framework.ts";

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-editor-show-hide");
const workspace = resolve(repoRoot, "e2e", "fixtures", "editor-show-hide-workspace");

async function palette(editor: ScenarioDriver, title: string): Promise<void> {
    await editor.sendKey("F1");
    await editor.waitForNode("#quickInput");
    await editor.sendText(title);
    await editor.waitForText((t) => t.includes(title));
    await editor.sendKey("Enter");
    await editor.waitForText((t) => !t.includes(title));
}

export default defineScenario({
    name: "editor-show-hide",
    title: "Deprecated TextEditor.show/hide: a kept editor comes back to the front, then closes its tab",
    seedUserData: userData,
    open: [workspace, resolve(workspace, "alpha.txt")],
    cols: 100,
    rows: 20,
    async run(editor) {
        await editor.waitForReady();
        await editor.waitForText((t) => t.includes("ALPHA-CONTENT"));
        await palette(editor, "Kept Editor: Remember Active");

        await editor.sendKey("Ctrl+P");
        await editor.waitForNode("#quickInput");
        await editor.sendText("beta.txt");
        await editor.waitForText((t) => t.includes("beta.txt"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("BETA-CONTENT") && !t.includes("ALPHA-CONTENT"));
        await editor.capture("switched-away");

        await palette(editor, "Kept Editor: Bring Back");
        await editor.waitForText((t) => t.includes("ALPHA-CONTENT"), { timeoutMs: 20_000 });
        await editor.capture("shown");

        await palette(editor, "Kept Editor: Close Its Tab");
        await editor.waitForText((t) => t.includes("BETA-CONTENT") && !t.includes("ALPHA-CONTENT"), {
            timeoutMs: 20_000,
        });
        await editor.capture("hidden");
    },
});
