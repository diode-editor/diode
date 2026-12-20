import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// `workspace.fs` of one extension on a scheme whose provider's extension is not active yet: `readFile` activates it by
// `onFileSystem:memfs`, waits for its provider and returns the content, as in VS Code — not `Unavailable` at once.

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-memfs");

export default defineScenario({
    name: "extension-file-system-consumer",
    title: "workspace.fs on a scheme without a provider yet activates onFileSystem:<scheme> and reads through it",
    seedUserData: userData,
    cols: 100,
    rows: 16,
    async run(editor) {
        await editor.waitForReady();
        // The provider's extension is not active: its status bar item isn't there yet.
        await editor.waitForText((t) => !t.includes("memfs:-"));

        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("MemFS Demo: Read Through workspace.fs");
        await editor.waitForText((t) => t.includes("MemFS Demo: Read Through workspace.fs"));
        await editor.sendKey("Enter");

        // The reader's output channel shows the provider's text, and the provider's extension is now active.
        await editor.waitForText(
            (t) => t.includes("read memfs:/folder/a.txt: alpha beta gamma") && t.includes("memfs:-"),
            {
                timeoutMs: 20_000,
            },
        );
        await editor.capture("read");
    },
});
