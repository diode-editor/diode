import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { frameToText } from "../helpers/frame.ts";

import { defineScenario, repoRoot } from "./framework.ts";

// Typed keys go through the `type` command, so an extension that overrides it (vim) gets every key. `demo-type-override`
// types each key in upper case through `default:type` and counts the keys in the status bar.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-type-override-"));
const textFile = join(sampleDir, "notes.txt");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-type-override");

export default defineScenario({
    name: "type-override",
    title: "An extension overriding `type` gets every typed key",
    seedUserData: userData,
    open: [sampleDir, textFile],
    cols: 90,
    rows: 16,
    // The extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async prepare() {
        writeFileSync(textFile, "first line\n");
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("UPPER: 0 keys"), { timeoutMs: 20_000 });

        // Key by key: `sendText` is a paste, and paste does not go through `type`.
        for (const key of [..."hello", "Enter", ..."diode"]) await editor.sendKey(key);
        const frame = await editor.waitForText((t) => t.includes("UPPER: 11 keys") && t.includes("DIODE"));
        const text = frameToText(frame);
        if (!text.includes("HELLO") || text.includes("hello")) throw new Error("the editor typed the keys itself");
        await editor.capture("typed in upper case by the extension");
    },
});
