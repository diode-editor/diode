import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { packRgb } from "@tuidom/core/common/colorUtils";
import type { GridSnapshot } from "@tuidom/core/rendering/gridSnapshot";

import { findTextCell } from "./frame.ts";
import { waitUntil } from "./waitFor.ts";

// alefragnani.Bookmarks from the registry: pure JS, no tool. Its gutter icon is an SVG `gutterIconPath`, which the
// editor draws as `●` in the default `bookmarks.gutterIconFillColor`.

export const BOOKMARKS_ID = "alefragnani.Bookmarks";

/** The default `bookmarks.gutterIconFillColor` (#157EFB): the color of the `●` in the gutter. */
const BOOKMARK_ICON_FG = packRgb(0x15, 0x7e, 0xfb);

/** Short lines: the Bookmarks tree row shows the line and `(Ln N, Col 1)` within the side bar's width. */
export const BOOKMARKS_FIRST_LINE = "const first = 1;";
export const BOOKMARKS_SECOND_LINE = "function sum(a, b) {";
export const BOOKMARKS_LAST_LINE = "const last = 2;";

const LINES = [
    BOOKMARKS_FIRST_LINE,
    BOOKMARKS_SECOND_LINE,
    "    return a + b;",
    "}",
    "",
    "// Bookmarks jump between the first and the last line.",
    "",
    BOOKMARKS_LAST_LINE,
];

/** 1-based, as the status bar shows it (`Ln 8, Col 1`). */
export const BOOKMARKS_LAST_LINE_NUMBER = LINES.indexOf(BOOKMARKS_LAST_LINE) + 1;

/** Writes `sum.js` (its first and last lines are the bookmarks' targets) into `dir`; returns its path. */
export function writeBookmarksProject(dir: string): string {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "sum.js");
    writeFileSync(file, [...LINES, ""].join("\n"));
    return file;
}

/** What both the marketplace check's session and a scenario's driver offer. */
interface IFrameDriver {
    captureFrame(): Promise<GridSnapshot>;
    waitForText(predicate: (text: string) => boolean, opts?: { timeoutMs?: number }): Promise<GridSnapshot>;
    click(x: number, y: number): Promise<void>;
}

/**
 * Whether the editor row showing `lineText` has the bookmark icon (`●` in its color) in its gutter: the line number
 * and the text follow it on the row (the Bookmarks tree shows the same text without the icon before it).
 */
function hasBookmarkIcon(frame: GridSnapshot, lineText: string): boolean {
    // Cells, not `frameLine` indices: a wide glyph earlier on the row shifts the string against the columns.
    return frame.cells.some((cell, i) => {
        if (cell.char !== "●" || cell.fg !== BOOKMARK_ICON_FG) return false;
        const rowEnd = (Math.floor(i / frame.cols) + 1) * frame.cols;
        const rest = frame.cells
            .slice(i + 1, rowEnd)
            .map((c) => c.char)
            .join("");
        return /^\s+\d+\s+(.*)$/u.exec(rest)?.[1].startsWith(lineText) === true;
    });
}

export async function waitForBookmarkIcons(driver: IFrameDriver, lines: readonly string[]): Promise<void> {
    await waitUntil(
        () => driver.captureFrame(),
        (frame) => lines.every((line) => hasBookmarkIcon(frame, line)),
        { describe: `the bookmark icon in the gutter of ${lines.join(" | ")}`, timeoutMs: 30_000, intervalMs: 300 },
    );
}

/** Clicks the Bookmarks tree row of `lineText`; the caret lands on `lineNumber` in the one tab of `sum.js`. */
export async function clickBookmarksTreeRow(driver: IFrameDriver, lineText: string, lineNumber: number): Promise<void> {
    const row = `${lineText} (Ln`;
    const frame = await driver.waitForText((t) => t.includes(row), { timeoutMs: 30_000 });
    const at = findTextCell(frame, row);
    if (at === null) throw new Error(`${row} is not on the frame`);
    await driver.click(at.x + 2, at.y);
    await driver.waitForText(
        (t) => t.includes(`Ln ${String(lineNumber)}, Col 1`) && t.split("sum.js ×").length === 2,
        { timeoutMs: 10_000 },
    );
}
