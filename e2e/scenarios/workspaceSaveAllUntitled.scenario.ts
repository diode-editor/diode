import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// The directory is populated in prepare: saving writes to disk, and the committed fixture must stay clean.

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-save-all");
const sampleDir = mkdtempSync(join(tmpdir(), "diode-saveall-untitled-demo-"));
const noteFile = join(sampleDir, "notes.txt");
const scratchFile = join(sampleDir, "scratch.txt");

export default defineScenario({
    name: "workspace-save-all-untitled",
    title: "workspace.saveAll(true): the untitled buffer comes to the front and asks Save As; Escape gives false",
    seedUserData: userData,
    open: [sampleDir, noteFile],
    cols: 100,
    rows: 24,
    // Extension host scenarios run a subprocess — Linux only.
    skipOn: ["win32", "darwin"],
    async prepare() {
        writeFileSync(noteFile, "draft\n");
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("draft") && t.includes("notes.txt ×"));
        await editor.sendText("edited ");
        await editor.sendKey("Ctrl+N");
        await editor.waitForText((t) => t.includes("Untitled-1"));
        await editor.sendText("scratch text");
        // Back to the file: the untitled buffer is behind, the command must bring it forward.
        await editor.sendKey("Ctrl+PageUp");
        await editor.waitForText((t) => t.includes("edited draft") && t.includes("Untitled-1 ●"));
        await editor.capture("dirty");

        const runCommand = async (): Promise<void> => {
            await editor.sendKey("F1");
            await editor.waitForNode("#quickInput");
            await editor.sendText("Save All Demo: Save Everything Including Untitled");
            await editor.waitForText((t) => t.includes("Save All Demo: Save Everything Including Untitled"));
            await editor.sendKey("Enter");
        };

        await runCommand();
        // The cursor is before the extension, which a long path leaves out of view.
        await editor.waitForText((t) => t.includes("Save As") && t.includes("/Untitled-1"), {
            timeoutMs: 20_000,
        });
        // The untitled buffer is in front (the dialog covers its text: the status bar shows its cursor after
        // "scratch text"), and the file was saved before it asked.
        await editor.waitForText((t) => t.includes("Ln 1, Col 13"));
        const notes = readFileSync(noteFile, "utf8");
        if (notes !== "edited draft\n") throw new Error(`notes.txt not saved before Save As: ${JSON.stringify(notes)}`);
        await editor.capture("save-as");

        await editor.sendKey("Escape");
        await editor.waitForText((t) => t.includes("saveAll: false") && t.includes("Untitled-1 ●"), {
            timeoutMs: 20_000,
        });
        await editor.capture("cancelled");

        await runCommand();
        await editor.waitForText((t) => t.includes("Save As") && t.includes("/Untitled-1"), {
            timeoutMs: 20_000,
        });
        // The name without its extension is selected: typing replaces it.
        await editor.sendText("scratch");
        await editor.waitForText((t) => t.includes("/scratch"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("saveAll: true") && t.includes("scratch.txt ×"), {
            timeoutMs: 20_000,
        });
        await editor.capture("saved");

        const onDisk = existsSync(scratchFile) ? readFileSync(scratchFile, "utf8") : null;
        if (onDisk !== "scratch text") throw new Error(`scratch.txt not saved to disk: ${JSON.stringify(onDisk)}`);
    },
});
