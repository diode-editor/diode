import { DisplayLine } from "@tuidom/core/common/displayLine";
import { wrapText } from "@tuidom/elements/completionlist/completionDetailsElement";

/** Wrapping text with links in it: the hover frame, toasts and welcome views. */

/** A run of a wrapped line: plain text (`link: -1`) or the label of link number `link`. */
export interface ILinkedSegment {
    readonly text: string;
    readonly link: number;
}

/**
 * `wrapText` of text with links in it, one segment per run of one owner; links are numbered in order from
 * `firstLink`. Wrapping only drops whitespace (a run of it becomes one space or a line break), so the lines
 * are walked against the source to find each character's owner.
 */
export function wrapLinked(
    nodes: readonly (string | { readonly label: string })[],
    width: number,
    firstLink = 0,
): ILinkedSegment[][] {
    let text = "";
    const owners: number[] = [];
    let links = firstLink;
    for (const node of nodes) {
        const label = typeof node === "string" ? node : node.label;
        const owner = typeof node === "string" ? -1 : links++;
        text += label;
        owners.push(...new Array<number>(label.length).fill(owner));
    }
    const result: ILinkedSegment[][] = [];
    let position = 0;
    const skipSpaces = (): void => {
        // `charAt` past the end is "", not a space.
        while (/\s/.test(text.charAt(position))) position++;
    };
    for (const line of wrapText(text, width)) {
        skipSpaces();
        const segments: ILinkedSegment[] = [];
        for (const char of line) {
            const link = owners[position];
            const last = segments.at(-1);
            if (last?.link === link) segments[segments.length - 1] = { text: last.text + char, link };
            else segments.push({ text: char, link });
            if (char === " ") skipSpaces();
            else position += char.length;
        }
        result.push(segments);
    }
    return result;
}

/** The link under column `column` of a line drawn from column `x`; -1 for plain text or past the end. */
export function linkAtColumn(segments: readonly ILinkedSegment[], x: number, column: number): number {
    let start = x;
    for (const segment of segments) {
        const end = start + new DisplayLine(segment.text).displayWidth;
        if (column >= start && column < end) return segment.link;
        start = end;
    }
    return -1;
}
