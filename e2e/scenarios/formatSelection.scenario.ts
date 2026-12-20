import { createRequire } from "node:module";
import { resolve } from "node:path";

import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, repoRoot } from "./framework.ts";

const require_ = createRequire(import.meta.url);
const sampleDir = resolve(repoRoot, "e2e", "fixtures", "formatSelectionSample");
const mainFile = resolve(sampleDir, "main.ts");

/** StyleFlags.Undercurl. */
const UNDERCURL = 8;

export default defineScenario({
    name: "format-selection-multi",
    title: "Format Selection over two selections: both formatted, the text between untouched",
    open: [sampleDir, mainFile],
    settings: {
        "diode.lsp.typescript.serverPath": require_.resolve("typescript-language-server/lib/cli.mjs"),
        "diode.lsp.typescript.tsserverPath": require_.resolve("typescript/lib/tsserver.js"),
    },
    cols: 100,
    rows: 24,
    skipOn: ["win32", "darwin"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("function second"));
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => frame.cells.some((cell) => (cell.style & UNDERCURL) !== 0),
            { describe: "undercurl squiggle from tsserver", timeoutMs: 120_000, intervalMs: 500 },
        );

        // Select the first `return  [1,2];` line, then Ctrl+D adds the identical one in `second`.
        await editor.sendKey("ArrowDown");
        await editor.sendKey("Home");
        await editor.sendKey("Shift+End");
        await editor.sendKey("Ctrl+D");
        await editor.waitForText((t) => t.includes("(2 selections)"));
        await editor.capture("two-selections");

        // Through the palette: on pc Ctrl+K Ctrl+F is taken by Go Forward (the collision table in docs/arch/workbench/Commands.md).
        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Format Selection");
        await editor.waitForText((t) => t.includes("Format Selection"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => !t.includes("return  [1,2];") && t.includes("return [1, 2];"), {
            timeoutMs: 60_000,
        });
        await editor.capture("formatted");
    },
});
