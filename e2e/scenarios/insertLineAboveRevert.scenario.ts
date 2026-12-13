import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");

/** The commands vim runs for `O` and `:e!`, from the palette and the File menu (#1384). */
export default defineScenario({
    name: "insert-line-above-revert",
    title: "Insert Line Above from the palette, then File → Revert File",
    open: [repoRoot, sampleFile],
    cols: 120,
    rows: 24,
    async run(editor) {
        await editor.waitForText((t) => t.includes("return greeting"));
        // The caret to the `return` line: Insert Line Above takes its indentation.
        await editor.sendKey("Ctrl+End");
        await editor.sendKey("ArrowUp");
        await editor.sendKey("ArrowUp");

        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Insert Line Above");
        await editor.waitForText((t) => t.includes("Insert Line Above"));
        await editor.sendKey("Enter");
        await editor.sendText("const unsaved = 1;");
        await editor.waitForText((t) => t.includes("    const unsaved = 1;"));
        await editor.capture("inserted");

        await editor.sendKey("Alt+F");
        await editor.waitForText((t) => t.includes("Revert File") && t.includes("Close Editor"));
        await editor.capture("menu");

        await editor.sendKey("Escape");
        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("File: Revert File");
        await editor.waitForText((t) => t.includes("File: Revert File"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => !t.includes("const unsaved") && t.includes("return greeting"));
        await editor.capture("reverted");
    },
});
