import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { findTextCell } from "../helpers/frame.ts";
import { TINYMIST_ID, TYPST_SAMPLE_DIR } from "../helpers/typstFixture.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario } from "./framework.ts";

// Typst from the marketplace: the REAL stock myriad-dreamin.tinymist is installed by id. The demo covers the spec:
// semantic highlighting, completion and hover of a function, a syntax error in Problems, Format Document (typstyle)
// and Export PDF. The PDF goes to a temporary directory (`tinymist.outputPath`), not into the fixture.

export default defineScenario({
    name: "tinymist",
    title: "Typst from the marketplace: highlighting, completion, hover, diagnostics, formatting and PDF export",
    open: [TYPST_SAMPLE_DIR, resolve(TYPST_SAMPLE_DIR, "main.typ")],
    installVsix: [TINYMIST_ID],
    network: true,
    cols: 100,
    rows: 26,
    settings: { "tinymist.outputPath": join(tmpdir(), "diode-tinymist-demo", "$name") },
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    async run(editor) {
        const palette = async (title: string): Promise<void> => {
            await editor.sendKey("F1");
            await editor.waitForNode("#quickInput");
            await editor.sendText(title);
            await editor.waitForText((t) => t.includes(title));
            await editor.sendKey("Enter");
        };

        // `*Strong*` and `_emphasis_` are bold and italic through the server's semantic tokens.
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => {
                const at = findTextCell(frame, "*Strong*");
                return at !== null && (frame.cells[at.y * frame.cols + at.x].style & StyleFlags.Bold) !== 0;
            },
            { describe: "*Strong* drawn bold by Tinymist", timeoutMs: 180_000, intervalMs: 500 },
        );
        await editor.capture("semantic-highlighting");

        // Key by key, as a user types: `#tab` offers `table`, then its signature in the hover.
        await editor.sendKey("Ctrl+End");
        for (const key of ["#", "t", "a", "b"]) await editor.sendKey(key);
        await editor.waitForNode("#suggestWidget", { timeoutMs: 30_000 });
        await editor.waitForText((t) => t.includes("table"), { timeoutMs: 30_000 });
        await editor.capture("completion");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("#table"));
        await editor.sendKey("ArrowLeft");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("let table("), { timeoutMs: 30_000 });
        await editor.capture("hover");
        await editor.sendKey("Escape");

        // An unclosed parenthesis: the undercurl and Typst's message in Problems.
        // Enter in Typst is `tinymist.onEnter`, a round trip to the server before the newline: wait for it.
        await editor.sendKey("End");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Ln 9, Col 1"), { timeoutMs: 10_000 });
        await editor.sendText("#let x = (1 +");
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
            { describe: "undercurl from Tinymist", timeoutMs: 60_000, intervalMs: 500 },
        );
        // Ctrl+K M: Ctrl+Shift+M needs a terminal that tells it from Ctrl+M.
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("m");
        await editor.waitForText((t) => t.includes("unclosed delimiter"), { timeoutMs: 30_000 });
        await editor.capture("diagnostics");

        // Format Document through typstyle.
        await editor.sendKey("Ctrl+P");
        await editor.waitForNode("#quickInput");
        await editor.sendText("messy.typ");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("#let   area( w,h )={w*h}"));
        await palette("Format Document");
        await editor.waitForText((t) => t.includes("#let area(w, h) = { w * h }"), { timeoutMs: 30_000 });
        await editor.capture("format");

        await palette("Typst: Export the Opened File as PDF");
        await editor.waitForText((t) => t.includes("Exported successfully"), { timeoutMs: 60_000 });
        await editor.capture("export-pdf");
    },
});
