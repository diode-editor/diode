import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { packRgb } from "@tuidom/core/common/colorUtils";
import type { GridSnapshot } from "@tuidom/core/rendering/gridSnapshot";
import type { SendMouseParams } from "@tuidom/inspector/protocol";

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
    sendMouse(params: SendMouseParams): Promise<void>;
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

/** Waits until the editor row showing `lineText` has no bookmark icon. */
export async function waitForNoBookmarkIcon(driver: IFrameDriver, lineText: string): Promise<void> {
    await waitUntil(
        () => driver.captureFrame(),
        (frame) => !hasBookmarkIcon(frame, lineText) && findTextCell(frame, lineText) !== null,
        { describe: `no bookmark icon in the gutter of ${lineText}`, timeoutMs: 30_000, intervalMs: 300 },
    );
}

/**
 * Right-clicks the line number of the editor row showing `lineText` (the digits right before the text) and waits for
 * the line's menu to show `item`.
 */
export async function openLineNumberMenu(driver: IFrameDriver, lineText: string, item: string): Promise<GridSnapshot> {
    const frame = await driver.captureFrame();
    const digit = lineNumberCell(frame, lineText);
    if (digit === null) throw new Error(`no editor row with a line number before ${lineText}`);
    for (const action of ["press", "release"] as const) {
        await driver.sendMouse({ action, button: "right", x: digit.x, y: digit.y });
    }
    return driver.waitForText((t) => t.includes(item), { timeoutMs: 10_000 });
}

/** Clicks the item of an open menu. */
export async function clickMenuItem(driver: IFrameDriver, item: string): Promise<void> {
    const frame = await driver.captureFrame();
    const at = findTextCell(frame, item);
    if (at === null) throw new Error(`${item} is not on the frame`);
    await driver.click(at.x + 1, at.y);
}

/** The last digit of the line number before `lineText` on an editor row, by cells. */
function lineNumberCell(frame: GridSnapshot, lineText: string): { x: number; y: number } | null {
    const char = (x: number, y: number): string => frame.cells[y * frame.cols + x].char;
    for (let y = 0; y < frame.rows; y++) {
        for (let x = 1; x + lineText.length <= frame.cols; x++) {
            if ([...lineText].some((c, i) => char(x + i, y) !== c)) continue;
            let left = x - 1;
            while (left >= 0 && char(left, y) === " ") left--;
            if (left < x - 1 && left >= 0 && /\d/u.test(char(left, y))) return { x: left, y };
        }
    }
    return null;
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
    await driver.waitForText((t) => t.includes(`Ln ${String(lineNumber)}, Col 1`) && t.split("sum.js ×").length === 2, {
        timeoutMs: 10_000,
    });
}
