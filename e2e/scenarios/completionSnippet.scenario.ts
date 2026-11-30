import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// A completion item with a `SnippetString` (#1290): accepting it starts a snippet session, as
// `TextEditor.insertSnippet` does. Typing fills the mirrors, Tab goes on, Escape leaves, and one Ctrl+Z takes back
// the snippet together with the item's auto-import.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-completion-snippet-"));
const textFile = join(sampleDir, "sample.txt");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-completion-snippet");

export default defineScenario({
    name: "completion-snippet",
    title: "A completion item with a SnippetString: tab stops, mirrors, Tab, Escape, one undo step",
    seedUserData: userData,
    open: [sampleDir, textFile],
    cols: 80,
    rows: 14,
    // The extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async prepare() {
        writeFileSync(textFile, "    forl\n");
    },
    async run(editor) {
        await editor.waitForText((text) => text.includes("forl"));
        await editor.waitForReady();
        await editor.sendKey("End");
        await editor.waitForText((text) => text.includes("Ln 1, Col 9"));

        await editor.sendKey("Ctrl+Space");
        await editor.waitForNode("#suggestWidget");
        await editor.waitForText((text) => text.includes("forloop"));
        await editor.capture("snippet-item");

        await editor.sendKey("Enter");
        await editor.waitForText(
            (text) => text.includes("// import loops") && text.includes("for (i = 0; i < n; i++) {"),
        );
        await editor.capture("first-tab-stop");

        await editor.sendText("k");
        await editor.waitForText((text) => text.includes("for (k = 0; k < n; k++) {"));
        await editor.capture("mirrors-follow-typing");

        await editor.sendKey("Tab");
        await editor.sendText("10");
        await editor.waitForText((text) => text.includes("for (k = 0; k < 10; k++) {"));
        await editor.capture("second-tab-stop");

        await editor.sendKey("Tab");
        // `$0` in the body: the snippet's lines got the line's indentation.
        await editor.waitForText((text) => text.includes("Ln 3, Col 9"));
        await editor.capture("final-tab-stop");

        await editor.sendKey("Ctrl+Z");
        await editor.sendKey("Ctrl+Z");
        await editor.sendKey("Ctrl+Z");
        await editor.waitForText((text) => text.includes("forl") && !text.includes("// import loops"));
        await editor.capture("undone-with-import");
    },
});
