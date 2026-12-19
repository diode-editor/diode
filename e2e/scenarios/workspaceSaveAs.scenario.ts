import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// The directory is populated in prepare: Save As writes to disk, and the committed fixture must stay clean.

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-save-as");
const sampleDir = mkdtempSync(join(tmpdir(), "diode-saveas-demo-"));
const source = join(sampleDir, "a.txt");
const target = join(sampleDir, "b.txt");

export default defineScenario({
    name: "workspace-save-as",
    title: "workspace.saveAs: an extension asks Save As for an open file and gets the new uri",
    seedUserData: userData,
    open: [sampleDir, source],
    cols: 110,
    rows: 22,
    // Extension host scenarios run a subprocess — Linux only.
    skipOn: ["win32", "darwin"],
    async prepare() {
        writeFileSync(source, "alpha\n");
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("alpha") && t.includes("a.txt ×"));

        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Save As Demo: Save Active Editor As");
        await editor.waitForText((t) => t.includes("Save As Demo: Save Active Editor As"));
        await editor.sendKey("Enter");
        // The dialog starts at the file's own path, as File: Save As does.
        await editor.waitForText((t) => t.includes("Save As") && t.includes(source), { timeoutMs: 20_000 });
        await editor.capture("dialog");

        await editor.sendKey("End");
        for (let i = 0; i < "a.txt".length; i++) await editor.sendKey("Backspace");
        await editor.sendText("b.txt");
        await editor.waitForText((t) => t.includes(target));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("saveAs: b.txt") && t.includes("b.txt ×"), { timeoutMs: 20_000 });
        const onDisk = readFileSync(target, "utf8");
        if (onDisk !== "alpha\n") throw new Error(`b.txt not written: ${JSON.stringify(onDisk)}`);
        await editor.capture("saved-as");
    },
});
