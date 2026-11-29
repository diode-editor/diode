import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// A `SnippetTextEdit` in a `WorkspaceEdit` (#1291): in the active editor it is a snippet session, as in VS Code —
// the first placeholder comes out selected, Tab moves to the next one, and one undo takes the whole edit back.

const textFile = resolve(repoRoot, "e2e", "fixtures", "snippet-text-edit.txt");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-snippet-text-edit");

export default defineScenario({
    name: "snippet-text-edit",
    title: "SnippetTextEdit in a WorkspaceEdit: a snippet session in the active editor",
    seedUserData: userData,
    open: [repoRoot, textFile],
    cols: 100,
    rows: 20,
    // Linux only: the extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    userKeybindings: [{ key: "f6", command: "snippetTextEditDemo.call" }],
    async run(editor) {
        await editor.waitForText((text) => text.includes("call"));
        await editor.waitForReady();

        await editor.sendKey("F6");
        await editor.waitForText((text) => text.includes("call(first, second)") && text.includes("Ln 1, Col 11"));
        await editor.capture("first-placeholder");

        await editor.sendKey("Tab");
        await editor.waitForText((text) => text.includes("Ln 1, Col 19"));
        await editor.capture("second-placeholder");

        await editor.sendKey("Ctrl+Z");
        await editor.waitForText((text) => !text.includes("call(first"));
        await editor.capture("one-undo-step");
    },
});
