import { resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// A DocumentPasteEditProvider of an extension (#1531): both the terminal's paste and Ctrl+V go through it, and one that
// fails leaves the text as it was copied. prepareDocumentPaste (#1532): a copy between two files keeps its source.
// Paste As... (#1533): the picker offers the edits and the plain text.

const textFile = resolve(repoRoot, "e2e", "fixtures", "paste-edit-provider.txt");
const sourceFile = resolve(repoRoot, "e2e", "fixtures", "paste-edit-provider-a.ts");
const targetFile = resolve(repoRoot, "e2e", "fixtures", "paste-edit-provider-b.ts");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-paste-edit-provider");

export default defineScenario({
    name: "paste-edit-provider",
    title: "A DocumentPasteEditProvider: the pasted text goes in as the extension made it",
    seedUserData: userData,
    open: [repoRoot, targetFile, sourceFile, textFile],
    cols: 100,
    rows: 20,
    // Linux only: the extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForText((text) => text.includes("paste provider ready"));
        await editor.waitForReady();

        await editor.sendKey("End");
        await editor.sendText("abc");
        await editor.waitForText((text) => text.includes("pasted: ABC"));
        await editor.capture("bracketed-paste");

        await editor.sendText("fail");
        await editor.waitForText((text) => text.includes("pasted: ABCfail"));

        // The line, copied without a selection, comes back through the provider as well.
        await editor.sendKey("Ctrl+C");
        await editor.sendKey("Ctrl+V");
        await editor.waitForText((text) => text.includes("PASTED: ABCFAIL"));
        await editor.capture("ctrl-v");

        await palette(editor, "Paste As...");
        await editor.waitForText((text) => text.includes("Select Paste Action") && text.includes("Insert Plain Text"));
        await editor.capture("paste-as");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.split("pasted: ABCfail").length === 3);
        await editor.capture("plain-text");

        // Tabs in the order of `open`: from the text file back to the source, then to the target.
        await editor.sendKey("Ctrl+PageUp");
        await editor.waitForText((text) => text.includes("answer = 42"));
        await editor.sendKey("Ctrl+C");
        await editor.sendKey("Ctrl+PageUp");
        await editor.waitForText((text) => text.includes("other = 1"));
        await editor.sendKey("Ctrl+V");
        await editor.waitForText((text) => text.includes("// from e2e/fixtures/paste-edit-provider-a.ts"));
        await editor.capture("copied-from");
    },
});
