import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// An inline completion with a `SnippetString` (#1292): the ghost is the snippet's text, Tab inserts it as a snippet with
// a session, and while the session lasts no inline suggestion is shown (`editor.inlineSuggest.suppressInSnippetMode`).

const sampleDir = mkdtempSync(join(tmpdir(), "diode-inline-snippet-"));
const textFile = join(sampleDir, "sample.txt");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-inline-snippet");

export default defineScenario({
    name: "inline-completion-snippet",
    title: "An inline completion with a SnippetString: plain ghost text, Tab starts a snippet session",
    seedUserData: userData,
    open: [sampleDir, textFile],
    cols: 80,
    rows: 12,
    // The extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async prepare() {
        writeFileSync(textFile, "\n");
    },
    async run(editor) {
        await editor.waitForText((text) => text.includes("Ln 1, Col 1"));
        await editor.waitForReady();
        await editor.sendText("l");
        // The extension activates asynchronously; on failure retype the last character (a new edit is a new request).
        // Escape closes the word-based suggest popup that opens until the provider exists.
        let ghostShown = false;
        for (let attempt = 0; attempt < 10 && !ghostShown; attempt++) {
            await editor.sendText("o");
            try {
                await editor.waitForText((text) => text.includes("log(msg, level)"), { timeoutMs: 2000 });
                ghostShown = true;
            } catch {
                await editor.sendKey("Escape");
                await editor.sendKey("Backspace");
            }
        }
        if (!ghostShown) throw new Error("inline-completion-snippet: ghost text did not appear in 10 attempts");
        await editor.capture("ghost-without-placeholders");

        await editor.sendKey("Tab");
        // The selected `msg` ends at Col 8.
        await editor.waitForText((text) => text.includes("log(msg, level)") && text.includes("Ln 1, Col 8"));
        await editor.capture("first-tab-stop");

        // "lo" in the tab stop would be offered `log(...)` again, but the snippet session suppresses it.
        await editor.sendText("lo");
        await editor.waitForText((text) => text.includes("log(lo, level)"));
        await editor.capture("no-ghost-in-session");

        await editor.sendKey("Tab");
        await editor.waitForText((text) => text.includes("Ln 1, Col 13"));
        await editor.capture("second-tab-stop");
    },
});
