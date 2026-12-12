import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { packRgb } from "@tuidom/core/common/colorUtils";
import type { GridSnapshot } from "@tuidom/core/rendering/gridSnapshot";
import type { SendMouseParams } from "@tuidom/inspector/protocol";

import { fgAfterText, findTextCell } from "./frame.ts";

// mechatroner.rainbow-csv from the registry: pure JS, no toolchain. Columns are colored by its TextMate grammars
// (`rainbow1`…`rainbow10` scopes), CSV Lint is a status bar item whose color says the verdict.

export const RAINBOW_CSV_ID = "mechatroner.rainbow-csv";

/** Record 3 has one field too many: CSV Lint reports it. */
const DATA_CSV = ["id,name,city", "1,Alice,Paris", "2,Bob,London,extra", "3,Carol,Berlin", ""].join("\n");

/** What the extension sets on its `CSVLint` item for an error and for a clean table. */
export const CSV_LINT_ERROR = packRgb(0xf4, 0x42, 0x42);
export const CSV_LINT_OK = packRgb(0x62, 0xf4, 0x42);

/** Writes `data.csv` (a record with an extra field) into `dir`; returns its path. */
export function writeRainbowCsvProject(dir: string): string {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "data.csv");
    writeFileSync(file, DATA_CSV);
    return file;
}

/**
 * Whether the columns of `data.csv` are drawn in rainbow: the three header fields in three colors, and a field of a
 * later record in the color of its column.
 */
export function showsRainbowColumns(frame: GridSnapshot): boolean {
    const id = fgAfterText(frame, "id,name");
    const name = fgAfterText(frame, "name,city");
    const city = fgAfterText(frame, "city");
    return (
        new Set([id, name, city]).size === 3 &&
        fgAfterText(frame, "Alice") === name &&
        fgAfterText(frame, "Paris") === city
    );
}

/** The foreground of the status bar's `CSVLint` label. */
export function csvLintColor(frame: GridSnapshot): number {
    return fgAfterText(frame, "CSVLint");
}

/** What the CSV Lint item's tooltip says about `data.csv`, beside the verdict's numbers. */
const CSV_LINT_TOOLTIP = ["Number of fields is not consistent", "Click to recheck"];

interface IMouseDriver {
    captureFrame(): Promise<GridSnapshot>;
    sendMouse(params: SendMouseParams): Promise<void>;
    waitForText(predicate: (text: string) => boolean, opts?: { timeoutMs?: number }): Promise<GridSnapshot>;
}

/** Rests the mouse on `CSVLint` in the status bar and waits for its tooltip to tell what is wrong. */
export async function hoverCsvLint(driver: IMouseDriver): Promise<void> {
    const cell = findTextCell(await driver.captureFrame(), "CSVLint");
    if (cell === null) throw new Error("no CSVLint in the status bar");
    await driver.sendMouse({ action: "move", button: "none", x: cell.x + 1, y: cell.y });
    await driver.waitForText((text) => CSV_LINT_TOOLTIP.every((part) => text.includes(part)), { timeoutMs: 10_000 });
}
