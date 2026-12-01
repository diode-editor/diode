import { resolve } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { MDX_ID, MDX_SAMPLE_DIR } from "../helpers/mdxFixture.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario } from "./framework.ts";

// MDX from the marketplace: the REAL stock unifiedjs.vscode-mdx is installed by id. The demo covers the spec: the
// highlighted document with TypeScript's squiggle in a JSX expression, hover on the imported component, and the
// toggle commands on a selection.

export default defineScenario({
    name: "mdx",
    title: "MDX from the marketplace: highlighting, diagnostics, hover and toggle commands in .mdx files",
    open: [MDX_SAMPLE_DIR, resolve(MDX_SAMPLE_DIR, "doc.mdx")],
    installVsix: [MDX_ID],
    network: true,
    cols: 100,
    rows: 24,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    async run(editor) {
        const goTo = async (lineColumn: string): Promise<void> => {
            await editor.sendKey("Ctrl+G");
            await editor.waitForNode("#quickInput");
            await editor.sendText(lineColumn);
            await editor.sendKey("Enter");
            await editor.waitForText((t) => t.includes(`Ln ${lineColumn.replace(":", ", Col ")}`));
        };

        // `{missingName.length}`: the squiggle, its message on Ctrl+K Ctrl+U.
        await editor.waitForText((t) => t.includes("{missingName.length}"));
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
            { describe: "undercurl in the JSX expression", timeoutMs: 180_000, intervalMs: 500 },
        );
        await goTo("9:3");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("Cannot find name 'missingName'."), { timeoutMs: 30_000 });
        await editor.capture("diagnostics");
        await editor.sendKey("Escape");

        // Hover on `<Button`: the signature and the doc comment from Button.tsx.
        await goTo("7:3");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("function Button(props") && t.includes("A button with a label."), {
            timeoutMs: 30_000,
        });
        await editor.capture("hover");
        await editor.sendKey("Escape");

        // Line 5: Ctrl+B makes `word` strong; `text` gets MDX: Toggle Emphasis from the palette (Ctrl+I is Tab in a
        // terminal without the kitty keyboard protocol).
        await goTo("5:26");
        for (let i = 0; i < "word".length; i++) await editor.sendKey("Shift+ArrowRight");
        await editor.sendKey("Ctrl+B");
        await editor.waitForText((t) => t.includes("a **word** here"), { timeoutMs: 30_000 });
        await editor.capture("toggle-strong");
        await goTo("5:15");
        for (let i = 0; i < "text".length; i++) await editor.sendKey("Shift+ArrowRight");
        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("MDX: Toggle Emphasis");
        await editor.waitForText((t) => t.includes("MDX: Toggle Emphasis"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("**bold** *text* and"), { timeoutMs: 30_000 });
        await editor.capture("toggle-emphasis");
    },
});
