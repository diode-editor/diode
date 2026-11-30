import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineScenario } from "./framework.ts";

// Insert Snippet (#1295): the palette's "Snippets: Insert Snippet" lists the snippets of the file's language (here
// the builtin TypeScript Language Basics), typing filters them, Enter inserts the picked one as a snippet session.
// A `keybindings.json` rule with `{ langId, name }` inserts a snippet by name without the picker.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-insert-snippet-"));
const tsFile = join(sampleDir, "sample.ts");

export default defineScenario({
    name: "insert-snippet",
    title: "Insert Snippet: the palette's picker of the language's snippets, and a key inserting one by name",
    open: [sampleDir, tsFile],
    cols: 100,
    rows: 24,
    settings: { "diode.lsp.typescript.enabled": false },
    userKeybindings: [
        {
            key: "f6",
            command: "editor.action.insertSnippet",
            args: { langId: "typescript", name: "Region Start" },
        },
    ],
    async prepare() {
        writeFileSync(tsFile, "const items = [1, 2, 3];\n\n");
    },
    async run(editor) {
        await editor.waitForText((text) => text.includes("const items"));
        await editor.waitForReady();
        await editor.sendKey("Ctrl+End");
        await editor.waitForText((text) => text.includes("Ln 3, Col 1"));

        await editor.sendKey("Ctrl+Shift+P");
        await editor.sendText("Insert Snippet");
        await editor.waitForText((text) => text.includes("Snippets: Insert Snippet"));
        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.includes("Select a snippet") && text.includes("TypeScript Language Basics"));
        await editor.capture("picker");

        await editor.sendText("For Loop");
        await editor.waitForText((text) => /for\s+For Loop/.test(text) && !text.includes("Class Definition"));
        await editor.capture("picker-filtered");

        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.includes("const element = array[index];"));
        await editor.capture("inserted-first-tab-stop");

        await editor.sendKey("Escape");
        await editor.sendKey("Ctrl+End");
        await editor.sendKey("Enter");
        await editor.sendKey("F6");
        await editor.waitForText((text) => text.includes("//#region"));
        await editor.capture("inserted-by-name-from-a-key");
    },
});
