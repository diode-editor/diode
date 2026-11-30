import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineScenario } from "./framework.ts";

// Surround with Snippet and file templates (#1298): with a line selected in a TypeScript file, Quick Fix (Ctrl+K
// Ctrl+Q, Ctrl+. where the terminal sends it) offers the built-in snippets that take the selection, the fifth and
// later behind More...; If Statement wraps the line. In an empty HTML file it offers "Start with: html doc", which
// fills the file.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-surround-snippet-"));
const tsFile = join(sampleDir, "sample.ts");
const htmlFile = join(sampleDir, "page.html");

export default defineScenario({
    name: "surround-with-snippet",
    title: "Surround with Snippet and Start with: a file template, from the Quick Fix menu",
    open: [sampleDir, tsFile],
    cols: 100,
    rows: 24,
    settings: { "diode.lsp.typescript.enabled": false },
    async prepare() {
        writeFileSync(tsFile, "console.log(items);\n");
        writeFileSync(htmlFile, "");
    },
    async run(editor) {
        await editor.waitForText((text) => text.includes("console.log(items);"));
        await editor.waitForReady();

        await editor.sendKey("Shift+End");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+Q");
        await editor.waitForText((text) => text.includes("Surround With:"));
        await editor.capture("surround-actions");

        // TypeScript has more than four: the rest are behind More..., the Surround with Snippet picker.
        await editor.sendText("More");
        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.includes("Select a snippet"));
        await editor.sendText("If Statement");
        await editor.waitForText((text) => !text.includes("For Loop"));
        await editor.capture("surround-picker");
        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.includes("if (condition) {"));
        await editor.capture("surrounded");

        await editor.sendKey("Escape");
        await editor.sendKey("Ctrl+P");
        await editor.sendText("page.html");
        await editor.waitForText((text) => text.includes("page.html"));
        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.includes("page.html ×"));
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+Q");
        await editor.waitForText((text) => text.includes("Start with: html doc"));
        await editor.capture("file-template-action");

        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.includes("<!DOCTYPE html>"));
        await editor.capture("filled");
    },
});
