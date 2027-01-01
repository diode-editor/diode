import { resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// An input box with `ignoreFocusOut`: a click in the editor leaves it on the screen and moves the keys to the editor,
// a click back continues the same text. Without the option the click closes the box.

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-quick-input-probe");

export default defineScenario({
    name: "quick-input-focus-out",
    title: "An input box with ignoreFocusOut stays open while the user works in the editor",
    seedUserData: userData,
    open: [repoRoot, sampleFile],
    cols: 100,
    rows: 30,
    // Linux only: the extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("Diode Probe"), { timeoutMs: 30000 });
        const clickEditor = (): Promise<void> => editor.clickNode("EditorElement", { dx: 20, dy: 8 });

        await palette(editor, "Ask Commit Message");
        await editor.waitForText((t) => t.includes("Commit message"), { timeoutMs: 20000 });
        await editor.sendText("fix: ");
        await clickEditor();
        await editor.sendText("LOOKED");
        await editor.waitForText((t) => t.includes("LOOKED") && t.includes("Commit message") && t.includes("fix:"));
        await editor.capture("editor-has-the-keys");

        await editor.clickNode("#quickInput", { dx: 10, dy: 1 });
        await editor.sendText("typo");
        await editor.waitForText((t) => t.includes("fix: typo"));
        await editor.capture("back-in-the-box");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Commit: fix: typo"), { timeoutMs: 20000 });

        await palette(editor, "Ask Secret");
        await editor.waitForText((t) => t.includes("Typed text is masked"), { timeoutMs: 20000 });
        await clickEditor();
        await editor.waitForText((t) => t.includes("Secret length: cancelled"), { timeoutMs: 20000 });
    },
});
