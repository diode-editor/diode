import { StyleFlags } from "@tuidom/core/common/styleFlags";
import type { GridSnapshot } from "@tuidom/core/rendering/gridSnapshot";

/** One frame row by index (untrimmed). */
export function frameLine(frame: GridSnapshot, y: number): string {
    let line = "";
    for (let x = 0; x < frame.cols; x++) line += frame.cells[y * frame.cols + x].char;
    return line;
}

/** Trailing whitespace is trimmed. */
export function frameToText(frame: GridSnapshot): string {
    const lines: string[] = [];
    for (let y = 0; y < frame.rows; y++) lines.push(frameLine(frame, y).replace(/\s+$/u, ""));
    return lines.join("\n");
}

/** The rows of a node's box (`NodeSnapshot.box`), cut to its columns: the text of a popup without the editor under it. */
export function textInBox(
    frame: GridSnapshot,
    box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): string {
    const lines: string[] = [];
    for (let y = box.y; y < Math.min(box.y + box.height, frame.rows); y++) {
        lines.push(frameLine(frame, y).slice(box.x, box.x + box.width));
    }
    return lines.join("\n");
}

export function dumpFrame(frame: GridSnapshot): string {
    const lines: string[] = [];
    for (let y = 0; y < frame.rows; y++) lines.push(`${String(y).padStart(2, " ")}|${frameLine(frame, y)}`);
    return lines.join("\n");
}

/** 0-based x/y of the substring start, or `null`. */
export function findTextCell(frame: GridSnapshot, needle: string): { x: number; y: number } | null {
    for (let y = 0; y < frame.rows; y++) {
        const x = frameLine(frame, y).indexOf(needle);
        if (x >= 0) return { x, y };
    }
    return null;
}

/** Foreground of the cell `dx` columns after the first occurrence of `needle`; throws when `needle` is not on the frame. */
export function fgAfterText(frame: GridSnapshot, needle: string, dx = 0): number {
    const at = findTextCell(frame, needle);
    if (at === null) throw new Error(`${JSON.stringify(needle)} is not on the frame`);
    return frame.cells[at.y * frame.cols + at.x + dx].fg;
}

/** Background of the cell `dx` columns after the first occurrence of `needle`; throws when `needle` is not on the frame. */
export function bgAfterText(frame: GridSnapshot, needle: string, dx = 0): number {
    const at = findTextCell(frame, needle);
    if (at === null) throw new Error(`${JSON.stringify(needle)} is not on the frame`);
    return frame.cells[at.y * frame.cols + at.x + dx].bg;
}

/** Whether exactly the `length` cells from `at` in its row are underlined, and not the cells on either side. */
export function isRunUnderlined(frame: GridSnapshot, at: { x: number; y: number }, length: number): boolean {
    const underlined = (x: number): boolean => (frame.cells[at.y * frame.cols + x].style & StyleFlags.Underline) !== 0;
    for (let x = at.x; x < at.x + length; x++) if (!underlined(x)) return false;
    return !underlined(at.x - 1) && !underlined(at.x + length);
}
