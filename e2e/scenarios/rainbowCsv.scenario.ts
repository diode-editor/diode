import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { textInBox } from "../helpers/frame.ts";
import {
    CSV_LINT_ERROR,
    CSV_LINT_OK,
    csvLintColor,
    hoverCsvLint,
    RAINBOW_CSV_ID,
    showsRainbowColumns,
    writeRainbowCsvProject,
} from "../helpers/rainbowCsvFixture.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, palette, type ScenarioDriver } from "./framework.ts";

// Rainbow CSV from the marketplace: the REAL stock mechatroner.rainbow-csv is installed by id. The demo covers the
// spec: rainbow columns, the column name of the field at the cursor in a hover, CSV Lint red on open for a record with
// an extra field (its tooltip says why) and green once it is fixed, Align / Shrink rewriting the table, and the `.tsv`
// and semicolon dialects.

const projectRoot = join(tmpdir(), "diode-scenario-rainbow-csv");

/** Semicolons in a `.csv` of 10 lines or more: the extension's autodetection switches it to `csv (semicolon)`. */
const SEMICOLON_CSV = ["sku;item;price", ...Array.from({ length: 11 }, (_, i) => `${i + 1};item${i + 1};${i + 9}.99`)]
    .concat("")
    .join("\n");

async function waitForLintColor(editor: ScenarioDriver, color: number, describe: string): Promise<void> {
    await waitUntil(
        () => editor.captureFrame(),
        (frame) => csvLintColor(frame) === color,
        {
            describe,
            timeoutMs: 20_000,
            intervalMs: 200,
        },
    );
}

async function openFile(editor: ScenarioDriver, name: string): Promise<void> {
    await editor.sendKey("Ctrl+P");
    await editor.waitForNode("#quickInput");
    await editor.sendText(name);
    await editor.waitForText((t) => t.includes(name));
    await editor.sendKey("Enter");
}

export default defineScenario({
    name: "rainbow-csv",
    title: "Rainbow CSV from the marketplace: rainbow columns, hover, CSV Lint, Align / Shrink, TSV and semicolons",
    open: [projectRoot, join(projectRoot, "data.csv")],
    installVsix: [RAINBOW_CSV_ID],
    network: true,
    cols: 100,
    rows: 20,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeRainbowCsvProject(projectRoot);
        writeFileSync(join(projectRoot, "sales.csv"), SEMICOLON_CSV);
        writeFileSync(join(projectRoot, "people.tsv"), "name\tage\tcity\nAnna\t31\tOslo\nBen\t27\tRome\n");
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("2,Bob,London,extra") && t.includes("CSVLint"));
        await waitUntil(() => editor.captureFrame(), showsRainbowColumns, {
            describe: "the columns of data.csv in rainbow colors",
            timeoutMs: 20_000,
            intervalMs: 200,
        });
        // The extension lints a CSV file on open: record 3 has an extra field, CSVLint is red.
        await waitForLintColor(editor, CSV_LINT_ERROR, "CSVLint painted red");
        await editor.capture("rainbow-columns");

        // The mouse on CSVLint: its tooltip tells what is wrong.
        await hoverCsvLint(editor);
        await editor.capture("csv-lint-tooltip");
        await editor.sendMouse({ action: "move", button: "none", x: 50, y: 5 });
        await editor.waitForText((t) => !t.includes("Click to recheck"));

        // The caret in `Paris` (line 2): the hover names its column.
        await editor.sendKey("Ctrl+G");
        await editor.sendText("2:10");
        await editor.sendKey("Enter");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        const hover = await editor.waitForNode("#hoverWidget");
        await waitUntil(
            async () => textInBox(await editor.captureFrame(), hover.box),
            (text) => text.includes("Col 3: city"),
            { describe: "the column name in the hover", timeoutMs: 20_000, intervalMs: 200 },
        );
        await editor.capture("hover");
        await editor.sendKey("Escape");

        // Without the extra field CSV Lint, run again from the palette, turns green.
        await editor.sendKey("Ctrl+G");
        await editor.sendText("3");
        await editor.sendKey("Enter");
        await editor.sendKey("End");
        for (let i = 0; i < ",extra".length; i++) await editor.sendKey("Backspace");
        await editor.waitForText((t) => !t.includes("extra"));
        await palette(editor, "Rainbow CSV: CSV Lint");
        await waitForLintColor(editor, CSV_LINT_OK, "CSVLint painted green");
        await editor.capture("csv-lint-ok");

        // Align pads every field to its column's width, Shrink takes the padding back out.
        await palette(editor, "Rainbow CSV: Align CSV Columns with whitespaces");
        await editor.waitForText((t) => t.includes("id, name , city"));
        await editor.capture("align");
        await palette(editor, "Rainbow CSV: Shrink CSV table - trim whitespaces");
        await editor.waitForText((t) => t.includes("id,name,city"));
        await editor.capture("shrink");

        // The other dialects: TSV by its extension, semicolons by autodetection.
        await openFile(editor, "people.tsv");
        await editor.waitForText((t) => t.includes("Anna") && t.includes("TSV"));
        await editor.capture("tsv");
        await openFile(editor, "sales.csv");
        await editor.waitForText((t) => t.includes("item1") && t.includes("CSV (semicolon)"));
        await editor.capture("semicolon");
    },
});
