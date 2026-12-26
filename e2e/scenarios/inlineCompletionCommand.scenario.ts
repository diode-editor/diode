import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// `InlineCompletionItem.command` (#1496): the extension's command runs once the suggestion is accepted and gets the
// extension's own object; a dismissed suggestion runs nothing. The `inline-ghost` fixture logs the runs to its OUTPUT.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-inline-command-"));
const textFile = join(sampleDir, "sample.txt");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-inline-ghost");

export default defineScenario({
    name: "inline-completion-command",
    title: "The command of an inline completion runs after Tab, not after Escape",
    seedUserData: userData,
    open: [sampleDir, textFile],
    cols: 100,
    rows: 24,
    // The extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    // The channel is opened by a user keybinding since the command palette steals focus.
    userKeybindings: [
        { key: "alt+j", command: "workbench.action.output.show.extensions.test.inline-ghost.inline-ghost" },
    ],
    async prepare() {
        writeFileSync(textFile, "\n");
    },
    async run(editor) {
        await editor.waitForText((text) => text.includes("Ln 1, Col 1"));
        await editor.waitForReady();
        await editor.sendText("h");
        // The extension activates asynchronously; on failure retype the last character (a new edit is a new request).
        let ghostShown = false;
        for (let attempt = 0; attempt < 10 && !ghostShown; attempt++) {
            await editor.sendText("e");
            try {
                await editor.waitForText((text) => text.includes("hello()"), { timeoutMs: 2000 });
                ghostShown = true;
            } catch {
                await editor.sendKey("Escape");
                await editor.sendKey("Backspace");
            }
        }
        if (!ghostShown) throw new Error("inline-completion-command: ghost text did not appear in 10 attempts");

        await editor.sendKey("Escape");
        await editor.waitForText((text) => !text.includes("hello()"));
        await editor.sendKey("Backspace");
        await editor.sendText("e");
        await editor.waitForText((text) => text.includes("hello()"));
        await editor.capture("ghost");

        await editor.sendKey("Tab");
        await editor.waitForText((text) => text.includes("Ln 1, Col 8"));
        await editor.sendKey("Alt+J");
        // Run 1: the dismissed suggestion before it ran nothing. The command reads the text with the edit in.
        await editor.waitForText((text) => text.includes('accepted 42 run=1 same=true line="hello()"'));
        await editor.capture("command-ran");
    },
});
