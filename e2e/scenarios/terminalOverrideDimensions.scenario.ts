import { resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// `Pseudoterminal.onDidOverrideDimensions`: 60 `#` wrap at the pty's 40th column, the panel is wider.

const sampleFile = resolve(repoRoot, "AGENTS.md");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-terminal-demo");

export default defineScenario({
    name: "terminal-override-dimensions",
    title: "Extension terminal with a fixed 40x10 grid in a wider panel",
    seedUserData: userData,
    open: [sampleFile],
    cols: 120,
    rows: 40,
    async run(editor) {
        await editor.waitForText((t) => t.includes("act:-"), { timeoutMs: 20_000 });

        await palette(editor, "Terminal Demo: Fixed 40x10 Grid");
        // The grid is 40 columns, the pty hears the panel's real width.
        await editor.waitForText((t) => /(?<!#)#{40}(?!#)/u.test(t) && /real (?!80x24)\d+x\d+/u.test(t), {
            timeoutMs: 15_000,
        });
        await editor.capture("fixed-grid");

        // Taller than 10 rows: the first line has scrolled off the grid, the field below it is empty.
        await palette(editor, "Terminal: Move Terminal into Editor Area");
        await editor.waitForText((t) => /real \d+x[23]\d/u.test(t));
        await editor.capture("editor-area");
    },
});
