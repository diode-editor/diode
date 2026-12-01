/** 0-based. */
export interface IPosition {
    readonly line: number;
    readonly character: number;
}

export function createPosition(line: number, character: number): IPosition {
    return { line, character };
}

export function comparePositions(a: IPosition, b: IPosition): number {
    if (a.line !== b.line) {
        return a.line - b.line;
    }
    return a.character - b.character;
}

export function positionsEqual(a: IPosition, b: IPosition): boolean {
    return a.line === b.line && a.character === b.character;
}

export interface IPositionClampTarget {
    readonly lineCount: number;
    getLineLength(line: number): number;
}

/**
 * Like `validatePosition` in vscode: the entry point for positions from external sources.
 * A position past the end of a line crashes the whole editor (occurrence highlighting
 * is called from render). A line before the document is its start, a line after it is its END:
 * an LSP edit appending the final newline at `(lineCount, 0)` (black, difflib edits) lands
 * after the last character, not before the last line.
 */
export function clampPositionToDocument(doc: IPositionClampTarget, position: IPosition): IPosition {
    if (position.line < 0) return { line: 0, character: 0 };
    const lastLine = doc.lineCount - 1;
    if (position.line > lastLine) return { line: lastLine, character: doc.getLineLength(lastLine) };
    const character = Math.min(Math.max(position.character, 0), doc.getLineLength(position.line));
    return { line: position.line, character };
}
