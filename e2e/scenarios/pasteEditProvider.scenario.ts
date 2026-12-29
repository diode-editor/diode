import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// A DocumentPasteEditProvider of an extension (#1531): both the terminal's paste and Ctrl+V go through it, and one that
// fails leaves the text as it was copied.

const textFile = resolve(repoRoot, "e2e", "fixtures", "paste-edit-provider.txt");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-paste-edit-provider");

export default defineScenario({
    name: "paste-edit-provider",
    title: "A DocumentPasteEditProvider: the pasted text goes in as the extension made it",
    seedUserData: userData,
    open: [repoRoot, textFile],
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
    },
});
