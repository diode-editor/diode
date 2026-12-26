import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// `InlineCompletionContext.selectedCompletionInfo` (#1497): ghost text that continues the item selected in the suggest
// popup. The `suggest-ghost` fixture answers only about the item `console`.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-inline-suggest-"));
const textFile = join(sampleDir, "sample.txt");
const LOG = 'console.log("hi")';

export default defineScenario({
    name: "inline-completion-suggest",
    title: "Ghost text continues the item selected in the suggest popup",
    seedUserData: resolve(repoRoot, "e2e", "fixtures", "user-data-with-suggest-ghost"),
    open: [sampleDir, textFile],
    cols: 100,
    rows: 24,
    // The extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async prepare() {
        writeFileSync(textFile, "\n");
    },
    async run(editor) {
        await editor.waitForText((text) => text.includes("Ln 1, Col 1"));
        await editor.waitForReady();
        // By key: a paste does not open the popup.
        for (const char of "con") await editor.sendKey(char);
        await editor.waitForNode("#suggestWidget");
        await editor.waitForText((text) => text.includes(LOG) && text.includes("constant"));
        await editor.capture("ghost-over-popup");

        await editor.sendKey("ArrowDown");
        await editor.waitForText((text) => !text.includes(LOG) && text.includes("constant"));
        await editor.capture("another-item");

        await editor.sendKey("ArrowUp");
        await editor.waitForText((text) => text.includes(LOG));
        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.includes("Ln 1, Col 8") && !text.includes("constant"));
        // Longer than the pause before a request: the rest of the suggestion is still there.
        await new Promise((done) => setTimeout(done, 500));
        await editor.waitForText((text) => text.includes(LOG));
        await editor.capture("item-accepted");

        await editor.sendKey("Tab");
        await editor.waitForText((text) => text.includes(`Ln 1, Col ${String(LOG.length + 1)}`));
        await editor.capture("ghost-accepted");
    },
});
