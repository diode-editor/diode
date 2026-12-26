import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { findTextCell, frameToText } from "../helpers/frame.ts";

import { defineScenario, repoRoot } from "./framework.ts";

// `demo-inlay-hints` gives its type hint `textEdits`: a double click writes the type into the file, and the provider,
// asked again, has no hint for a typed variable. The parameter hint has none: a double click on it does nothing.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-inlay-hints-dblclick-"));
const tsFile = join(sampleDir, "sample.ts");

export default defineScenario({
    name: "inlay-hints-double-click",
    title: "Double click on an inlay hint writes it into the text",
    seedUserData: resolve(repoRoot, "e2e", "fixtures", "user-data-with-inlay-hints"),
    open: [sampleDir, tsFile],
    cols: 80,
    rows: 16,
    // The extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async prepare() {
        writeFileSync(tsFile, "const total = add(1, 2);\n");
    },
    async run(editor) {
        /** Four events in a row without settling — within the double-click window. */
        const doubleClick = async (text: string): Promise<void> => {
            const at = findTextCell(await editor.captureFrame(), text);
            if (at === null) throw new Error(`${text} is not on the frame`);
            for (let i = 0; i < 2; i++) {
                await editor.sendMouse({ action: "press", button: "left", ...at });
                await editor.sendMouse({ action: "release", button: "left", ...at });
            }
        };

        await editor.waitForText((t) => t.includes("const total : number = add(left: 1, 2);"), { timeoutMs: 20_000 });
        await editor.waitForReady();
        await editor.capture("before");

        await doubleClick(": number");
        await editor.waitForText((t) => t.includes("const total: number = add(left: 1, 2);"));
        await editor.capture("the type is text");

        await doubleClick("left:");
        const frame = await editor.waitForText((t) => t.includes("Ln 1, Col 27"));
        if (frameToText(frame).includes("selected")) throw new Error("the word under the hint is selected");
        await editor.capture("a hint without edits does nothing");
    },
});
