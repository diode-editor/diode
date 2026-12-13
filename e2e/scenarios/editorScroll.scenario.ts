import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// 121 lines: 30 sections of a header and three indented items. The demo extension shows
// `TextEditor.visibleRanges` in the status bar, `C1 <first>-<last> #<events>`, lines 1-based.
const sampleFile = resolve(repoRoot, "e2e", "fixtures", "visible-ranges.hello");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-visible-ranges");

export default defineScenario({
    name: "editor-scroll",
    title: "editorScroll and revealLine from keybindings.json",
    seedUserData: userData,
    open: [sampleFile],
    cols: 120,
    rows: 24,
    userKeybindings: [
        { key: "ctrl+alt+j", command: "editorScroll", args: { to: "down", by: "line", value: 3 } },
        { key: "ctrl+alt+d", command: "editorScroll", args: { to: "down", by: "halfPage", revealCursor: true } },
        { key: "ctrl+alt+t", command: "revealLine", args: { lineNumber: 99, at: "top" } },
        { key: "ctrl+alt+c", command: "revealLine", args: { lineNumber: "59", at: "center" } },
    ],
    // Linux only: the extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForText((t) => /C1 1-\d+ #/.test(t), { timeoutMs: 20_000 });
        await editor.capture("start");

        // Three lines down, the cursor stays on line 1 (off screen now).
        await editor.sendKey("Ctrl+Alt+j");
        await editor.waitForText((t) => /C1 4-\d+ #[1-9]/.test(t) && t.includes("Ln 1, Col 1"), { timeoutMs: 5000 });
        await editor.capture("three-lines-down");

        // Half a page down brings the cursor along.
        await editor.sendKey("Ctrl+Alt+d");
        await editor.waitForText((t) => /C1 (1[0-9])-\d+ #/.test(t) && !t.includes("Ln 1, Col 1"), { timeoutMs: 5000 });
        await editor.capture("half-page-with-cursor");

        // Line 100 (0-based 99) at the top of the editor.
        await editor.sendKey("Ctrl+Alt+t");
        await editor.waitForText((t) => /C1 100-\d+ #/.test(t), { timeoutMs: 5000 });
        await editor.capture("line-100-at-top");

        // Line 60 in the center.
        await editor.sendKey("Ctrl+Alt+c");
        await editor.waitForText((t) => /C1 (5\d)-(6\d) #/.test(t), { timeoutMs: 5000 });
        await editor.capture("line-60-centered");
    },
});
