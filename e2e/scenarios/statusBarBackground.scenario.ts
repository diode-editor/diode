import { resolve } from "node:path";

import { bgAfterText, fgAfterText } from "../helpers/frame.ts";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// `StatusBarItem.backgroundColor` on the Status Bar Demo extension: `$(error) LSP down` on the error background of
// Dark Modern with white text, then the warning background; a color other than these two is dropped, as in VS Code,
// and reads back `undefined`.

const sampleFile = resolve(repoRoot, "AGENTS.md");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-status-bar-demo");

/** Upstream defaults for Dark Modern, which sets neither: darken(errorForeground / editorWarning.foreground, .4). */
const ERROR_BACKGROUND = 0xc72e0f;
const WARNING_BACKGROUND = 0x7a6400;
const WHITE = 0xffffff;

export default defineScenario({
    name: "status-bar-background",
    title: "Status bar item on the error and warning backgrounds",
    seedUserData: userData,
    open: [sampleFile],
    cols: 120,
    rows: 24,
    // Linux only: the extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForText((t) => t.includes(" Demo "), { timeoutMs: 20_000 });

        await palette(editor, "Status Bar Demo: Error Background");
        let frame = await editor.waitForText((t) => t.includes("LSP down"), { timeoutMs: 5000 });
        if (bgAfterText(frame, "LSP down") !== ERROR_BACKGROUND || fgAfterText(frame, "LSP down") !== WHITE) {
            throw new Error("the error item is not white on the error background");
        }
        await editor.capture("error");

        await palette(editor, "Status Bar Demo: Warning Background");
        frame = await editor.waitForText((t) => t.includes("LSP slow"), { timeoutMs: 5000 });
        if (bgAfterText(frame, "LSP slow") !== WARNING_BACKGROUND || fgAfterText(frame, "LSP slow") !== WHITE) {
            throw new Error("the warning item is not white on the warning background");
        }
        await editor.capture("warning");

        await palette(editor, "Status Bar Demo: Other Background");
        frame = await editor.waitForText((t) => t.includes("LSP bg undefined"), { timeoutMs: 5000 });
        if (bgAfterText(frame, "LSP bg undefined") === WARNING_BACKGROUND) {
            throw new Error("the dropped background left the warning one in place");
        }
        await editor.capture("other-dropped");
    },
});
