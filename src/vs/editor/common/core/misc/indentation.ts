import { getLeadingWhitespace } from "../../../../base/common/strings.ts";

export interface IIndentOptions {
    readonly tabSize: number;
    readonly insertSpaces: boolean;
}

/** Visible width of a whitespace-only text. */
export function indentWidth(whitespace: string, tabSize: number): number {
    let width = 0;
    for (const char of whitespace) width += char === "\t" ? tabSize - (width % tabSize) : 1;
    return width;
}

export function indentOfWidth(width: number, { tabSize, insertSpaces }: IIndentOptions): string {
    if (insertSpaces) return " ".repeat(width);
    return "\t".repeat(Math.floor(width / tabSize)) + " ".repeat(width % tabSize);
}

/** Upstream `normalizeIndentation`: the leading whitespace by the indent settings, the rest as is. */
export function normalizeIndentation(text: string, options: IIndentOptions): string {
    const leading = getLeadingWhitespace(text);
    return indentOfWidth(indentWidth(leading, options.tabSize), options) + text.slice(leading.length);
}

/** Upstream `ShiftCommand.shiftIndent`: on to the next tab stop. */
export function shiftIndent(indentation: string, options: IIndentOptions): string {
    const width = indentWidth(indentation, options.tabSize);
    return indentOfWidth(width + options.tabSize - (width % options.tabSize), options);
}

/** Upstream `ShiftCommand.unshiftIndent`: back to the previous tab stop. */
export function unshiftIndent(indentation: string, options: IIndentOptions): string {
    const width = indentWidth(indentation, options.tabSize);
    return indentOfWidth(Math.max(0, width - (width % options.tabSize || options.tabSize)), options);
}
