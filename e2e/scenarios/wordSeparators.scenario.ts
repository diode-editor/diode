import { resolve } from "node:path";

import { defineScenario, doubleClick, repoRoot } from "./framework.ts";

const cssFile = resolve(repoRoot, "e2e", "fixtures", "wordPattern.css");

export default defineScenario({
    name: "word-separators",
    title: "editor.wordSeparators without the hyphen for CSS: a double click and Ctrl+Left / Ctrl+Right take the whole `font-size`",
    open: [repoRoot, cssFile],
    cols: 150,
    rows: 24,
    settings: { "[css]": { "editor.wordSeparators": "`~!@#$%^&*()=+[{]}\\|;:'\",.<>/?" } },
    async run(editor) {
        await editor.waitForText((t) => t.includes("font: serif"));

        await doubleClick(editor, "font-size: 2em");
        await editor.waitForText((t) => t.includes("Ln 2, Col 14"));
        await editor.capture("double-click");

        await editor.sendKey("Ctrl+ArrowLeft");
        await editor.waitForText((t) => t.includes("Ln 2, Col 5"));
        await editor.sendKey("Ctrl+ArrowRight");
        await editor.waitForText((t) => t.includes("Ln 2, Col 14"));
        await editor.capture("ctrl-right");
    },
});
