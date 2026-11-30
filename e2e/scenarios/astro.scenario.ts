import { resolve } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { ASTRO_ID, ASTRO_SAMPLE_DIR } from "../helpers/astroFixture.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario } from "./framework.ts";

// Astro from the marketplace: the REAL stock astro-build.astro-vscode is installed by id. The demo covers the spec:
// the highlighted page with TypeScript's squiggle in the frontmatter, completion of an HTML tag and of the imported
// component in the template, hover and Go to Definition on the component.

export default defineScenario({
    name: "astro",
    title: "Astro from the marketplace: diagnostics, completion, hover and definition in .astro files",
    open: [ASTRO_SAMPLE_DIR, resolve(ASTRO_SAMPLE_DIR, "src", "pages", "index.astro")],
    installVsix: [ASTRO_ID],
    network: true,
    cols: 100,
    rows: 24,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    async run(editor) {
        const goTo = async (lineColumn: string): Promise<void> => {
            await editor.sendKey("Ctrl+G");
            await editor.sendText(lineColumn);
            await editor.sendKey("Enter");
        };

        // `const count: number = "three"`: the squiggle, its message on Ctrl+K Ctrl+U.
        await editor.waitForText((t) => t.includes('const count: number = "three";'));
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
            { describe: "undercurl in the frontmatter", timeoutMs: 180_000, intervalMs: 500 },
        );
        await goTo("3:8");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("Type 'string' is not assignable to type 'number'."), {
            timeoutMs: 30_000,
        });
        await editor.capture("diagnostics");
        await editor.sendKey("Escape");

        // A new line in the template: HTML tags, then the imported component.
        await goTo("7:1");
        await editor.sendKey("End");
        await editor.sendKey("Enter");
        // Key by key, as a user types: one `sendText` arrives as a single input and opens no popup.
        for (const key of ["<", "s", "e"]) await editor.sendKey(key);
        await editor.waitForNode("#suggestWidget", { timeoutMs: 30_000 });
        await editor.waitForText((t) => t.includes("section"), { timeoutMs: 30_000 });
        await editor.capture("html-completion");
        await editor.sendKey("Escape");
        await editor.sendKey("Backspace");
        await editor.sendKey("Backspace");
        await editor.sendKey("C");
        await editor.sendKey("a");
        await editor.waitForNode("#suggestWidget", { timeoutMs: 30_000 });
        await editor.waitForText((t) => t.includes("Card"), { timeoutMs: 30_000 });
        await editor.capture("component-completion");
        await editor.sendKey("Escape");

        // Hover on `<Card`, then F12 into Card.astro.
        await goTo("6:7");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("function Card(_props: Props)"), { timeoutMs: 30_000 });
        await editor.capture("hover");
        await editor.sendKey("Escape");
        await editor.sendKey("F12");
        await editor.waitForText((t) => t.includes("Astro.props") && t.includes("Card.astro"), { timeoutMs: 30_000 });
        await editor.capture("definition");
    },
});
