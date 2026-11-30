import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineScenario } from "./framework.ts";

// Snippets of an extension (#1293): the builtin TypeScript Language Basics contributes `for` → "For Loop". Ctrl+Space
// on `fo` offers it with its description, the details panel shows the body, Enter inserts it as a snippet session.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-extension-snippets-"));
const tsFile = join(sampleDir, "sample.ts");

export default defineScenario({
    name: "extension-snippets",
    title: "Extension snippets in the suggest widget: `for` → For Loop, the body in the details, Enter → tab stops",
    open: [sampleDir, tsFile],
    cols: 100,
    rows: 20,
    // Only the snippets and the buffer words: the language server's items would push the snippet off the list.
    settings: { "diode.lsp.typescript.enabled": false },
    async prepare() {
        writeFileSync(tsFile, "const items = [1, 2, 3];\nfo\n");
    },
    async run(editor) {
        await editor.waitForText((text) => text.includes("const items"));
        await editor.waitForReady();
        await editor.sendKey("ArrowDown");
        await editor.sendKey("End");
        await editor.waitForText((text) => text.includes("Ln 2, Col 3"));

        await editor.sendKey("Ctrl+Space");
        await editor.waitForNode("#suggestWidget");
        await editor.waitForText((text) => /for\s+For Loop/.test(text));
        await editor.capture("snippet-items");

        await editor.sendKey("Ctrl+Space");
        await editor.waitForText((text) => text.includes("for (let index = 0; index < array.length; index++) {"));
        await editor.capture("snippet-body-in-details");

        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.includes("const element = array[index];"));
        await editor.capture("first-tab-stop");

        await editor.sendText("i");
        await editor.waitForText((text) => text.includes("for (let i = 0; i < array.length; i++) {"));
        await editor.capture("mirrors-follow-typing");

        await editor.sendKey("Tab");
        await editor.sendText("items");
        await editor.waitForText((text) => text.includes("const element = items[i];"));
        await editor.capture("second-tab-stop");
    },
});
