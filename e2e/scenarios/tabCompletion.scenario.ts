import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineScenario } from "./framework.ts";

// Tab completion (#1296): with `editor.tabCompletion: onlySnippets`, `for` + Tab in a `.ts` file expands the builtin
// TypeScript Language Basics "For Loop" without the popup; `fo` + Tab is a plain Tab; Tab then walks the tab stops.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-tab-completion-"));
const tsFile = join(sampleDir, "sample.ts");

export default defineScenario({
    name: "tab-completion",
    title: "Tab completion of snippets: `for` + Tab → For Loop with tab stops, `fo` + Tab → a plain Tab",
    open: [sampleDir, tsFile],
    cols: 100,
    rows: 20,
    settings: {
        "diode.lsp.typescript.enabled": false,
        "editor.tabCompletion": "onlySnippets",
        "editor.quickSuggestions": { other: false, comments: false, strings: false },
    },
    async prepare() {
        writeFileSync(tsFile, "const items = [1, 2, 3];\nfo\n");
    },
    async run(editor) {
        await editor.waitForText((text) => text.includes("const items"));
        await editor.waitForReady();
        await editor.sendKey("ArrowDown");
        await editor.sendKey("End");
        await editor.waitForText((text) => text.includes("Ln 2, Col 3"));

        await editor.sendKey("Tab");
        await editor.waitForText((text) => text.includes("Ln 2, Col 5"));
        await editor.capture("fo-tab-is-a-plain-tab");

        await editor.sendKey("Ctrl+Z");
        await editor.waitForText((text) => text.includes("Ln 2, Col 3"));
        await editor.sendText("r");
        await editor.sendKey("Tab");
        await editor.waitForText((text) => text.includes("for (let index = 0; index < array.length; index++) {"));
        await editor.capture("for-tab-expands-the-snippet");

        await editor.sendText("i");
        await editor.waitForText((text) => text.includes("for (let i = 0; i < array.length; i++) {"));
        await editor.sendKey("Tab");
        await editor.sendText("items");
        await editor.waitForText((text) => text.includes("const element = items[i];"));
        await editor.capture("tab-walks-the-tab-stops");
    },
});
