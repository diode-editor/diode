import { resolve } from "node:path";

import { frameLine } from "../helpers/frame.ts";

import { defineScenario, repoRoot, type ScenarioDriver } from "./framework.ts";

const cssFile = resolve(repoRoot, "e2e", "fixtures", "wordPattern.css");

async function doubleClick(editor: ScenarioDriver, text: string): Promise<void> {
    const frame = await editor.captureFrame();
    const y = Array.from({ length: frame.rows }, (_, row) => row).find((row) => frameLine(frame, row).includes(text));
    if (y === undefined) throw new Error(`no \`${text}\` in the frame`);
    const x = frameLine(frame, y).indexOf(text);
    // Four events in a row fit the double-click window.
    for (let i = 0; i < 2; i++) {
        await editor.sendMouse({ action: "press", button: "left", x, y });
        await editor.sendMouse({ action: "release", button: "left", x, y });
    }
}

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
        await editor.waitForText((t) => t.includes("Ln 2, Col 14 (9 selected)"));
        await editor.capture("double-click");

        await editor.sendKey("Ctrl+ArrowLeft");
        await editor.waitForText((t) => t.includes("Ln 2, Col 5"));
        await editor.sendKey("Ctrl+ArrowRight");
        await editor.waitForText((t) => t.includes("Ln 2, Col 14"));
        await editor.capture("ctrl-right");
    },
});
