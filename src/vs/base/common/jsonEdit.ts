import { applyEdits, type FormattingOptions, type JSONPath, modify } from "jsonc-parser";

/** Upstream `jsonEdit.setProperty`: JSONC text with the value at `path` replaced, or removed when `undefined`; the rest keeps its text. */
export function setProperty(content: string, path: JSONPath, value: unknown): string {
    return applyEdits(content, modify(content, path, value, { formattingOptions: formattingOptionsOf(content) }));
}

/**
 * As upstream's edit through the text model with detected indentation: the first indented line tells tabs or the
 * number of spaces; a file without one gets 4 spaces.
 */
function formattingOptionsOf(content: string): FormattingOptions {
    const indent = /^([ \t]+)\S/m.exec(content)?.[1];
    // For tabs `tabSize` does not matter.
    return { insertSpaces: indent?.includes("\t") !== true, tabSize: indent?.length ?? 4 };
}
