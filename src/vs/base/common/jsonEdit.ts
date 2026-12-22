import { applyEdits, type FormattingOptions, type JSONPath, modify } from "jsonc-parser";

/** Upstream `jsonEdit.setProperty`: JSONC text with the value at `path` replaced, or removed when `undefined`; the rest keeps its text. */
export function setProperty(content: string, path: JSONPath, value: unknown): string {
    return applyEdits(content, modify(content, path, value, { formattingOptions: formattingOptionsOf(content) }));
}

/**
 * As upstream's edit through the text model with detected indentation (`guessIndentation`): tabs or spaces by the first
 * indented line, their number by the most frequent step between neighbouring lines. The first line alone would lie: in
 * a file whose root object opens on one line with its key, it is already two levels deep. No indented line: 4 spaces.
 */
function formattingOptionsOf(content: string): FormattingOptions {
    const indents = [...content.matchAll(/^([ \t]*)\S/gm)].map((match) => match[1]);
    // For tabs `tabSize` does not matter.
    const insertSpaces = indents.find((indent) => indent !== "")?.includes("\t") !== true;
    const frequency = new Map<number, number>();
    for (let i = 1; i < indents.length; i++) {
        const step = Math.abs(indents[i].length - indents[i - 1].length);
        if (step > 0) frequency.set(step, (frequency.get(step) ?? 0) + 1);
    }
    const [mostFrequent] = [...frequency].sort(([a, timesA], [b, timesB]) => timesB - timesA || a - b);
    return { insertSpaces, tabSize: frequency.size === 0 ? 4 : mostFrequent[0] };
}
