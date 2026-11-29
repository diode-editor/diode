import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// A snippet nested in a snippet session (#1294): in the first tab stop of `log` the completion item `pair` goes in
// as a snippet of its own, merged into the session, as in VS Code. Tab walks its tab stops and its end, then the
// outer tab stop; Shift+Tab goes back across; Ctrl+Z takes the nested snippet back, and the session is on its tab
// stop again.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-nested-snippet-"));
const textFile = join(sampleDir, "sample.txt");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-completion-snippet");

export default defineScenario({
    name: "nested-snippet",
    title: "A snippet completion inside a snippet session nests into it: Tab through both, Ctrl+Z back to the outer one",
    seedUserData: userData,
    open: [sampleDir, textFile],
    cols: 80,
    rows: 14,
    // The extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async prepare() {
        writeFileSync(textFile, "log\n");
    },
    async run(editor) {
        await editor.waitForText((text) => text.includes("log"));
        await editor.waitForReady();
        await editor.sendKey("End");
        await editor.waitForText((text) => text.includes("Ln 1, Col 4"));

        await editor.sendKey("Ctrl+Space");
        await editor.waitForNode("#suggestWidget");
        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.includes("console.log(value, label);"));
        await editor.capture("outer-first-tab-stop");

        await editor.sendText("pai");
        await editor.sendKey("Ctrl+Space");
        await editor.waitForNode("#suggestWidget");
        await editor.waitForText((text) => text.includes("pair"));
        await editor.capture("nested-item");

        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.includes("console.log([left, right], label);"));
        await editor.capture("nested-first-tab-stop");

        // Undo takes the nested snippet back; the session is on the outer tab stop: Tab goes to `label`.
        await editor.sendKey("Ctrl+Z");
        await editor.waitForText((text) => text.includes("console.log(pai, label);"));
        await editor.sendKey("Tab");
        await editor.sendText("tag");
        await editor.waitForText((text) => text.includes("console.log(pai, tag);"));
        await editor.capture("nested-undone-outer-session-on");

        await editor.sendKey("Shift+Tab");
        await editor.sendText("pai");
        await editor.sendKey("Ctrl+Space");
        await editor.waitForNode("#suggestWidget");
        await editor.waitForText((text) => text.includes("pair"));
        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.includes("console.log([left, right], tag);"));

        await editor.sendText("a");
        await editor.sendKey("Tab");
        await editor.sendText("b");
        await editor.waitForText((text) => text.includes("console.log([a, b], tag);"));
        await editor.capture("nested-second-tab-stop");

        await editor.sendKey("Tab");
        // The nested snippet's end, after its `]`.
        await editor.waitForText((text) => text.includes("Ln 1, Col 19"));
        await editor.sendKey("Tab");
        await editor.sendText("pt");
        await editor.waitForText((text) => text.includes("console.log([a, b], pt);"));
        await editor.capture("outer-second-tab-stop");

        await editor.sendKey("Shift+Tab");
        await editor.waitForText((text) => text.includes("Ln 1, Col 19"));
        await editor.sendKey("Shift+Tab");
        await editor.sendText("c");
        await editor.waitForText((text) => text.includes("console.log([a, c], pt);"));
        await editor.capture("back-across-into-nested");
    },
});
