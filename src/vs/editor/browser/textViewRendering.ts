import { blendRgb, DEFAULT_COLOR } from "@tuidom/core/common/colorUtils";
import type { DisplayLine } from "@tuidom/core/common/displayLine";
import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { StyleFlags } from "@tuidom/core/common/styleFlags";
import type { RenderContext } from "@tuidom/core/dom/tuiElement";

import { findFirstIdxMonotonousOrArrLen } from "../../base/common/arraysFind.ts";
import type { IPosition } from "../common/core/iPosition.ts";
import type { IRange } from "../common/core/iRange.ts";
import type { ISelection } from "../common/core/iSelection.ts";
import type { ResolvedTokenStyle } from "../common/languages/iTokenStyleResolver.ts";
import type { IExtensionTextDecoration } from "../common/model/iExtensionTextDecoration.ts";
import type { IInlineInsertion } from "../common/model/iInlineInsertion.ts";
import type { EditorViewState } from "../common/viewModel/editorViewState.ts";
import type { LineInsertions } from "../common/viewModel/lineInsertions.ts";
import {
    composedCaretOffset,
    composedFragmentStart,
    composedInsertionPointOffset,
    composedLineContent,
    composedOffset,
    documentOffset,
    NO_LINE_INSERTIONS,
} from "../common/viewModel/lineInsertions.ts";

import type { EditorMouseTarget, IEditorTextMouseTarget } from "./editorMouseTarget.ts";
import type { SemanticTokenIndex, TokenIndex } from "./tokenIndex.ts";
import { applySemanticStyle, packStyleFlags } from "./tokenIndex.ts";

export interface ITextViewportGeometry {
    scrollTop: number;
    scrollLeft: number;
    visibleLines: number;
    viewLineCount: number;
    contentCols: number;
    gutterW: number;
    insertions: LineInsertions;
    /** Document rows of the viewport (view zones left out), from {@link buildViewportRows}. */
    rows: readonly TextViewportRow[];
}

/** Like {@link EditorViewState.viewLineStartColumn}, but on an already built composed line. */
function fragmentStartColumn(
    viewState: EditorViewState,
    displayLine: DisplayLine,
    insertions: LineInsertions,
    line: number,
    viewLine: number,
): number {
    const start = viewState.viewLineRange(viewLine).start;
    return displayLine.offsetToColumn(composedFragmentStart(insertions, line, start));
}

/**
 * One document row of the viewport, resolved once per frame: every overlay pass of the frame
 * reads it instead of asking the projection per range (200 K occurrences × screen rows).
 */
export class TextViewportRow {
    private displayLineValue: DisplayLine | null = null;

    public constructor(
        private readonly viewState: EditorViewState,
        private readonly insertions: LineInsertions,
        public readonly screenY: number,
        public readonly viewLine: number,
        public readonly logLine: number,
        public readonly lineContent: string,
        /** `[fragStart, fragEnd)` of the line on this row; the whole line without wrap. */
        public readonly fragStart: number,
        public readonly fragEnd: number,
    ) {}

    /** Only the last fragment carries the virtual newline cell (+1 past the end). */
    public get isLastFragment(): boolean {
        return this.fragEnd === this.lineContent.length;
    }

    /** The composed line, otherwise the highlight drifts from the tail after the insertions. */
    public get displayLine(): DisplayLine {
        this.displayLineValue ??= this.viewState.displayLineFor(
            composedLineContent(this.insertions, this.logLine, this.lineContent),
        );
        return this.displayLineValue;
    }

    public get fragmentStartColumn(): number {
        return this.displayLine.offsetToColumn(composedFragmentStart(this.insertions, this.logLine, this.fragStart));
    }
}

/**
 * Logical lines grow with screenY, so the result is sorted by `logLine`. `Array.from`, not a
 * counting loop: a `screenY--` mutant never reached the bound and timed out on the whole suite.
 */
export function buildViewportRows(
    viewState: EditorViewState,
    scrollTop: number,
    visibleLines: number,
    insertions: LineInsertions,
): TextViewportRow[] {
    const rows = Array.from({ length: visibleLines }, (_, screenY) => {
        const viewLine = scrollTop + screenY;
        const logLine = viewState.visualToLogicalLine(viewLine);
        // A view zone row and a row past the end have no text to highlight.
        if (logLine < 0) return null;
        const frag = viewState.viewLineRange(viewLine);
        return new TextViewportRow(
            viewState,
            insertions,
            screenY,
            viewLine,
            logLine,
            viewState.document.getLineContent(logLine),
            frag.start,
            frag.end,
        );
    });
    return rows.filter((row) => row !== null);
}

export function forEachRangeCell(
    range: IRange,
    geo: ITextViewportGeometry,
    visit: (screenX: number, screenY: number, column: number, row: TextViewportRow) => void,
): void {
    const rows = geo.rows;
    const first = findFirstIdxMonotonousOrArrLen(rows, (row) => row.logLine >= range.start.line);
    for (let i = first; i < rows.length && rows[i].logLine <= range.end.line; i++) {
        const row = rows[i];
        const { logLine, lineContent } = row;
        const dl = row.displayLine;
        const rangeStartChar = logLine === range.start.line ? range.start.character : 0;
        const rangeEndChar = logLine === range.end.line ? range.end.character : lineContent.length + 1;
        const startChar = Math.max(rangeStartChar, row.fragStart);
        const endChar = Math.min(rangeEndChar, row.isLastFragment ? lineContent.length + 1 : row.fragEnd);

        const fragStartCol = row.fragmentStartColumn;
        // Insertions at either end lie outside the range: the start is the character's column,
        // the exclusive end an insertion point (insertions there stay right of it).
        const startCol = dl.offsetToColumn(composedOffset(geo.insertions, logLine, startChar)) - fragStartCol;
        const endCol =
            (endChar > lineContent.length
                ? dl.displayWidth + 1
                : dl.offsetToColumn(composedInsertionPointOffset(geo.insertions, logLine, endChar))) - fragStartCol;

        const screenXStart = Math.max(0, startCol - geo.scrollLeft);
        const screenXEnd = Math.min(geo.contentCols, endCol - geo.scrollLeft);

        for (let screenX = screenXStart; screenX < screenXEnd; screenX++) {
            visit(geo.gutterW + screenX, row.screenY, screenX + geo.scrollLeft + fragStartCol, row);
        }
    }
}

/** The insertion a display column of the composed line belongs to. */
function insertionAt(
    insertions: LineInsertions,
    line: number,
    displayLine: DisplayLine,
    column: number,
): IInlineInsertion | undefined {
    let shift = 0;
    // Stryker disable next-line ArrayDeclaration: a garbage insertion has no offset, so no column is inside it
    for (const insertion of insertions.get(line) ?? []) {
        const start = insertion.offset + shift;
        shift += insertion.text.length;
        const end = start + insertion.text.length;
        if (column >= displayLine.offsetToColumn(start) && column < displayLine.offsetToColumn(end)) {
            return insertion;
        }
    }
    return undefined;
}

/** Whether a display column of the composed line belongs to an insertion that keeps its own background. */
function isOutsideRangeBackgrounds(geo: ITextViewportGeometry, row: TextViewportRow, column: number): boolean {
    return insertionAt(geo.insertions, row.logLine, row.displayLine, column)?.outsideRangeBackgrounds === true;
}

/** Whether a display column belongs to an insertion with a background of its own (an Error Lens message). */
function hasOwnBackground(geo: ITextViewportGeometry, row: TextViewportRow, column: number): boolean {
    const insertion = insertionAt(geo.insertions, row.logLine, row.displayLine, column);
    return insertion?.bg !== undefined || insertion?.bgToken !== undefined;
}

/** Only the patched colors (an absent one is kept): the glyph and the rest of the cell are kept too. */
function paintRangeColors(
    context: RenderContext,
    range: IRange,
    patch: { bg?: number; fg?: number },
    geo: ITextViewportGeometry,
): void {
    forEachRangeCell(range, geo, (screenX, screenY, column, row) => {
        if (!isOutsideRangeBackgrounds(geo, row, column)) context.setCell(screenX, screenY, patch);
    });
}

/** Only `bg`: the glyph and fg under the highlight are kept. */
export function paintRangeBackground(
    context: RenderContext,
    range: IRange,
    bg: number,
    geo: ITextViewportGeometry,
): void {
    paintRangeColors(context, range, { bg }, geo);
}

/**
 * The range upstream's inline class covers: with `isWholeLine` every line of the range, from its start to its end
 * (`ViewModelDecorations` widens it so).
 */
function glyphRangeOf({ range, isWholeLine }: IExtensionTextDecoration): IRange {
    if (!isWholeLine) return range;
    return {
        start: { line: range.start.line, character: 0 },
        end: { line: range.end.line, character: Number.MAX_SAFE_INTEGER },
    };
}

/**
 * The cells holding the glyphs of the range: the newline cell past the line end and an insertion that keeps its
 * own look (an inlay hint) are left alone, as upstream's inline class wraps the text only.
 */
function forEachRangeGlyphCell(
    range: IRange,
    geo: ITextViewportGeometry,
    visit: (screenX: number, screenY: number) => void,
): void {
    forEachRangeCell(range, geo, (screenX, screenY, column, row) => {
        if (column >= row.displayLine.displayWidth || isOutsideRangeBackgrounds(geo, row, column)) return;
        visit(screenX, screenY);
    });
}

/**
 * In set order, a later decoration over an earlier one; a range off the viewport costs a binary search over
 * the rows, so thousands of them (Trailing Spaces on a big file) don't slow the frame. An absent color leaves
 * the cell's own. A whole-line background covers the text area of every row of the range's lines, like
 * upstream `_renderWholeLineDecorations`; its `fg` and `style` still paint only the glyphs. `opacity` is left to
 * {@link paintExtensionTextDecorationOpacity}, which needs the final background.
 */
export function paintExtensionTextDecorations(
    context: RenderContext,
    decorations: readonly IExtensionTextDecoration[],
    geo: ITextViewportGeometry,
): void {
    for (const decoration of decorations) {
        const { range, bg, fg, isWholeLine, style } = decoration;
        if (!isWholeLine) {
            paintRangeColors(context, range, { bg, fg }, geo);
        } else {
            for (const row of geo.rows) {
                if (row.logLine < range.start.line || row.logLine > range.end.line) continue;
                // An insertion's own background lies over the line's, as upstream's `::after` box over the line layer.
                // Stryker disable next-line EqualityOperator: equivalent — contentCols reaches the element's right edge, a cell past it is cut by the element's clip
                for (let x = 0; x < geo.contentCols; x++) {
                    if (hasOwnBackground(geo, row, x + geo.scrollLeft + row.fragmentStartColumn)) continue;
                    context.setCell(geo.gutterW + x, row.screenY, { bg });
                }
            }
            paintRangeColors(context, glyphRangeOf(decoration), { fg }, geo);
        }
        // Stryker disable next-line ConditionalExpression: performance only — OR-ing no attributes changes no cell
        if (style !== undefined) {
            // The attributes join what the token set (a bold keyword stays bold under a strikethrough).
            forEachRangeGlyphCell(glyphRangeOf(decoration), geo, (screenX, screenY) => {
                const cell = context.getCell(screenX, screenY);
                if (cell !== null) context.setCell(screenX, screenY, { style: cell.style | style });
            });
        }
    }
}

/**
 * `opacity` of the decorations: each glyph color is blended toward the background the cell ends up with — the
 * selection, the current find match — as CSS opacity shows whatever lies under the text. Goes after the
 * background passes; overlapping decorations blend twice, as nested CSS opacities multiply.
 */
export function paintExtensionTextDecorationOpacity(
    context: RenderContext,
    decorations: readonly IExtensionTextDecoration[],
    geo: ITextViewportGeometry,
): void {
    for (const decoration of decorations) {
        const { opacity } = decoration;
        if (opacity === undefined) continue;
        forEachRangeGlyphCell(glyphRangeOf(decoration), geo, (screenX, screenY) => {
            const cell = context.getCell(screenX, screenY);
            // A terminal default color has no RGB to blend.
            if (cell === null || cell.fg === DEFAULT_COLOR || cell.bg === DEFAULT_COLOR) return;
            context.setCell(screenX, screenY, { fg: blendRgb(cell.fg, cell.bg, opacity) });
        });
    }
}

/**
 * Ranges sorted by position and not overlapping (find matches, word occurrences): two binary
 * searches cut them down to the visible lines, so the cost follows the screen, not the file.
 * `skipIndex` leaves one out (the current find match is painted later, on top).
 */
export function paintSortedRangeBackgrounds(
    context: RenderContext,
    ranges: readonly IRange[],
    bg: number,
    geo: ITextViewportGeometry,
    skipIndex = -1,
): void {
    forEachVisibleSortedRange(ranges, geo, (range, i) => {
        if (i !== skipIndex) paintRangeBackground(context, range, bg, geo);
    });
}

/** Ranges sorted by position and not overlapping, cut down to the visible lines. */
export function forEachVisibleSortedRange(
    ranges: readonly IRange[],
    geo: ITextViewportGeometry,
    visit: (range: IRange, index: number) => void,
): void {
    const rows = geo.rows;
    if (rows.length === 0) return;
    const firstLine = rows[0].logLine;
    const lastLine = rows[rows.length - 1].logLine;
    const first = findFirstIdxMonotonousOrArrLen(ranges, (range) => range.end.line >= firstLine);
    for (let i = first; i < ranges.length && ranges[i].start.line <= lastLine; i++) visit(ranges[i], i);
}

export interface IPaintTextLineParams {
    /** Computed by the caller, which owns the tabSize. */
    displayLine: DisplayLine;
    tokenIndex: TokenIndex | null;
    resolveStyle: (metadata: number) => ResolvedTokenStyle;
    /** Overrides TextMate only in attributes the theme sets. */
    semanticIndex: SemanticTokenIndex | null;
    screenY: number;
    gutterW: number;
    contentCols: number;
    scrollLeft: number;
    /** Shifts the line's column window under wrap, like scrollLeft but per row. */
    startColumn: number;
    /** Beyond it lies the NEXT fragment's text; spaces are painted up to the edge instead. */
    endColumnExclusive: number;
    fg: number;
    bg: number;
    /** False for diff: the added/deleted line background must win over the token background. */
    allowTokenBg: boolean;
    /**
     * Sorted by offset, as in {@link LineInsertions}. Their slots skip token lookup; offsets right
     * of them are mapped back to document offsets.
     */
    insertions: readonly IPaintTextLineInsertion[];
}

export interface IPaintTextLineInsertion {
    /** Document offset of the insertion point. */
    readonly offset: number;
    readonly length: number;
    readonly fg: number;
    /** Already composited; absent — the line's background. */
    readonly bg?: number;
    readonly style: number;
}

/** Walks DISPLAY columns to handle wide characters, tabs and horizontal scroll. */
export function paintTextLine(context: RenderContext, params: IPaintTextLineParams): void {
    const {
        displayLine,
        tokenIndex,
        semanticIndex,
        resolveStyle,
        screenY,
        gutterW,
        contentCols,
        scrollLeft,
        startColumn,
    } = params;
    const insertions = params.insertions;
    // Slots come in increasing offset order, so the insertions are walked once per line: `shift`
    // is the length of those already passed, the composed offset runs that far ahead.
    let next = 0;
    let shift = 0;

    let screenX = 0;
    while (screenX < contentCols) {
        const displayCol = scrollLeft + startColumn + screenX;
        if (displayCol >= params.endColumnExclusive) {
            context.setCell(gutterW + screenX, screenY, {
                char: " ",
                fg: params.fg,
                bg: params.bg,
                style: StyleFlags.None,
                width: 1,
            });
            screenX++;
            continue;
        }
        const char = displayLine.charAtColumn(displayCol);
        if (char === "") {
            screenX++;
            continue;
        }
        const slot = displayLine.graphemeAtColumn(displayCol);
        /* v8 ignore start -- defensive: columns past the line end (>= endColumnExclusive <= displayWidth) went to the fill above; within the painted range a slot always exists */
        // Stryker disable next-line ConditionalExpression,EqualityOperator,BlockStatement: unreachable defensive guard, see v8 ignore
        if (slot === undefined) {
            screenX++;
            continue;
        }
        /* v8 ignore stop */
        const width = slot.displayWidth;

        let fg = params.fg;
        let bg = params.bg;
        let style: number = StyleFlags.None;
        while (next < insertions.length && slot.offset >= insertions[next].offset + shift + insertions[next].length) {
            shift += insertions[next].length;
            next++;
        }
        // Stryker disable next-line ConditionalExpression,EqualityOperator: past the end the array yields `undefined` anyway
        const insertion = next < insertions.length ? insertions[next] : undefined;
        if (insertion !== undefined && slot.offset >= insertion.offset + shift) {
            fg = insertion.fg;
            bg = insertion.bg ?? bg;
            style = insertion.style;
        } else {
            const offset = slot.offset - shift;
            const metadata = tokenIndex?.metadataAt(offset);
            // Stryker disable next-line ConditionalExpression: with no token the resolver returns an empty style for `undefined`, giving the same fg/bg/style
            if (metadata !== undefined) {
                const resolved = resolveStyle(metadata);
                if (resolved.fg !== undefined) fg = resolved.fg;
                if (params.allowTokenBg && resolved.bg !== undefined) bg = resolved.bg;
                style = packStyleFlags(resolved);
            }
            const semantic = semanticIndex?.styleAt(offset);
            if (semantic) ({ fg, flags: style } = applySemanticStyle(semantic, fg, style));
        }

        if (slot.grapheme === "\t") {
            // Grid/TerminalRenderer only know width 1 and 2, so a tab is expanded into spaces.
            for (let i = 0; i < width && screenX + i < contentCols; i++) {
                context.setCell(gutterW + screenX + i, screenY, { char: " ", fg, bg, style, width: 1 });
            }
            screenX += width;
        } else if (width === 2 && screenX + 1 >= contentCols) {
            context.setCell(gutterW + screenX, screenY, { char: " ", fg, bg, style, width: 1 });
            screenX++;
        } else {
            context.setCell(gutterW + screenX, screenY, { char, fg, bg, style, width });
            screenX += width;
        }
    }
}

export interface IPaintPhantomTextParams {
    displayLine: DisplayLine;
    screenY: number;
    gutterW: number;
    contentCols: number;
    fg: number;
    bg: number;
    /** Packed {@link StyleFlags}. */
    style: number;
    /** Columns of the text cut off on the left; a wide character across the edge is not painted. */
    scrollLeft?: number;
}

/**
 * A ghost text view zone row (`lines[1..]`); the suggestion's first line never gets here,
 * it is spliced into its own line as an inline insertion ({@link LineInsertions}).
 */
export function paintPhantomText(context: RenderContext, params: IPaintPhantomTextParams): void {
    const { displayLine, screenY, gutterW, contentCols, fg, bg, style, scrollLeft = 0 } = params;

    let col = scrollLeft;
    // Cutting off past the line end is about speed: RenderContext clips to the element
    // rectangle, so boundary mutants cannot be killed.
    // Stryker disable next-line EqualityOperator: see above
    while (col < displayLine.displayWidth) {
        const x = col - scrollLeft;
        // Stryker disable next-line ConditionalExpression,EqualityOperator: viewport clipping is about speed, setCell outside the rectangle returns silently anyway
        if (x >= contentCols) break;
        const char = displayLine.charAtColumn(col);
        // The continuation column of a wide character cut by the left edge.
        if (char === "") {
            col++;
            continue;
        }
        const slot = displayLine.graphemeAtColumn(col);
        /* v8 ignore start -- defensive: within displayWidth a slot always exists (see paintTextLine) */
        // Stryker disable ConditionalExpression,EqualityOperator,BlockStatement,UpdateOperator: unreachable defensive guard, see v8 ignore
        if (slot === undefined) {
            col++;
            continue;
        }
        // Stryker restore ConditionalExpression,EqualityOperator,BlockStatement,UpdateOperator
        /* v8 ignore stop */
        const width = slot.displayWidth;

        if (slot.grapheme === "\t") {
            // Tab spaces are indistinguishable from the tail's background spaces: the fill exists for
            // fg/style that are invisible on a space; only the col step is observable, so fill mutants cannot be killed.
            // Stryker disable ConditionalExpression,LogicalOperator,EqualityOperator,ArithmeticOperator,BlockStatement,ObjectLiteral,StringLiteral,CallExpression: see above
            for (let i = 0; i < width && x + i < contentCols; i++) {
                context.setCell(gutterW + x + i, screenY, { char: " ", fg, bg, style, width: 1 });
            }
            // Stryker restore ConditionalExpression,LogicalOperator,EqualityOperator,ArithmeticOperator,BlockStatement,ObjectLiteral,StringLiteral,CallExpression
            col += width;
        } else if (width === 2 && x + 1 >= contentCols) {
            // A space at the edge is indistinguishable from background (see the tab above); only
            // the fact that the wide character is NOT painted is observable.
            // Stryker disable next-line ArithmeticOperator,ObjectLiteral,StringLiteral,CallExpression: see above
            context.setCell(gutterW + x, screenY, { char: " ", fg, bg, style, width: 1 });
            col++;
        } else {
            context.setCell(gutterW + x, screenY, { char, fg, bg, style, width });
            col += width;
        }
    }
}

/** `null` when the cursor is outside the visible area. */
export function caretLocalCell(
    viewState: EditorViewState,
    gutterW: number,
    size: Size,
    insertions: LineInsertions = NO_LINE_INSERTIONS,
): Point | null {
    const primary = viewState.selections[0];
    const cursorVisualLine = viewState.viewLineForPosition(primary.active.line, primary.active.character);
    const cursorLineContent = viewState.getViewLine(cursorVisualLine);
    const cursorDl = viewState.displayLineFor(composedLineContent(insertions, primary.active.line, cursorLineContent));
    const localX =
        cursorDl.offsetToColumn(composedCaretOffset(insertions, primary.active.line, primary.active.character)) -
        fragmentStartColumn(viewState, cursorDl, insertions, primary.active.line, cursorVisualLine) -
        viewState.scrollLeft +
        gutterW;
    const localY = cursorVisualLine - viewState.scrollTop;

    if (localX < gutterW || localX >= size.width || localY < 0 || localY >= size.height) {
        return null;
    }
    return new Point(localX, localY);
}

/**
 * The cell a mouse target starts at, `null` when its row is not in the viewport any more. A start scrolled under the
 * gutter (a tab, a long insertion) is the first column that is seen.
 */
export function mouseTargetLocalCell(
    viewState: EditorViewState,
    gutterW: number,
    height: number,
    { position, injectedText }: IEditorTextMouseTarget,
): Point | null {
    const { line, character } = position;
    const viewLine = viewState.viewLineForPosition(line, character);
    const y = viewLine - viewState.scrollTop;
    if (y < 0 || y >= height) return null;
    const insertions = viewState.lineInsertions;
    const dl = viewState.displayLineFor(composedLineContent(insertions, line, viewState.getViewLine(viewLine)));
    const offset = (injectedText === undefined ? composedOffset : composedCaretOffset)(insertions, line, character);
    const column = dl.offsetToColumn(offset) - fragmentStartColumn(viewState, dl, insertions, line, viewLine);
    return new Point(Math.max(column - viewState.scrollLeft + gutterW, gutterW), y);
}

export interface ICaretColors {
    readonly fg: number;
    readonly bg: number;
}

/**
 * The terminal has a single hardware cursor, so multi-cursor is painted with cells. The patch has
 * no `char`/`width`: the glyph is kept, and `Grid.updateCell` paints a wide character's
 * continuation cell. `style` is reset explicitly so the cursor does not carry the glyph's bold/undercurl.
 */
export function paintCarets(
    context: RenderContext,
    viewState: EditorViewState,
    selections: readonly ISelection[],
    colors: ICaretColors,
    geo: ITextViewportGeometry,
): void {
    // The viewport cutoffs below are about speed: setCell clips to the element rectangle and
    // returns silently on a miss, so their mutants cannot be killed.
    // Stryker disable EqualityOperator,ConditionalExpression,LogicalOperator: see above
    const displayLineByDocLine = new Map<number, DisplayLine>();
    for (const selection of selections) {
        const row = viewState.viewLineForPosition(selection.active.line, selection.active.character);
        if (row < 0) continue;
        const screenY = row - geo.scrollTop;
        if (screenY < 0 || screenY >= geo.visibleLines) continue;

        // The per-line DisplayLine cache is pure memoization.
        // Stryker disable next-line CallExpression: see above
        let dl = displayLineByDocLine.get(selection.active.line);
        if (dl === undefined) {
            dl = viewState.displayLineFor(
                composedLineContent(
                    geo.insertions,
                    selection.active.line,
                    viewState.document.getLineContent(selection.active.line),
                ),
            );
            // Stryker disable next-line CallExpression: cache fill, does not change the result
            displayLineByDocLine.set(selection.active.line, dl);
        }

        const localX =
            dl.offsetToColumn(composedCaretOffset(geo.insertions, selection.active.line, selection.active.character)) -
            fragmentStartColumn(viewState, dl, geo.insertions, selection.active.line, row) -
            geo.scrollLeft;
        if (localX < 0 || localX >= geo.contentCols) continue;
        // Stryker restore EqualityOperator,ConditionalExpression,LogicalOperator

        context.setCell(geo.gutterW + localX, screenY, {
            fg: colors.fg,
            bg: colors.bg,
            style: StyleFlags.None,
        });
    }
}

/**
 * The insertion drawn in this very cell. Unlike {@link docPositionAt} nothing is clamped: the gutter, a view zone
 * and the space past the end of a row have none.
 */
export function insertionAtCell(
    viewState: EditorViewState,
    gutterW: number,
    localX: number,
    localY: number,
): IInlineInsertion | undefined {
    const target = mouseTargetAtCell(viewState, gutterW, localX, localY);
    return target.type === "text" ? target.injectedText : undefined;
}

/** Upstream `MouseTargetFactory.createMouseTarget`, as far as a cell grid tells the targets apart. */
export function mouseTargetAtCell(
    viewState: EditorViewState,
    gutterW: number,
    localX: number,
    localY: number,
): EditorMouseTarget {
    if (localX < gutterW) return { type: "gutter" };
    const viewLine = viewState.scrollTop + localY;
    const line = viewState.visualToLogicalLine(viewLine);
    if (line < 0) return { type: viewState.viewLineKind(viewLine) === "zone" ? "viewZone" : "empty" };
    const insertions = viewState.lineInsertions;
    const dl = viewState.displayLineFor(composedLineContent(insertions, line, viewState.document.getLineContent(line)));
    const column =
        fragmentStartColumn(viewState, dl, insertions, line, viewLine) + localX - gutterW + viewState.scrollLeft;
    // Insertions at a fragment boundary end the row before it.
    const rowEnd = composedOffset(insertions, line, viewState.viewLineRange(viewLine).end);
    if (column >= dl.offsetToColumn(rowEnd)) return { type: "empty" };
    const injectedText = insertionAt(insertions, line, dl, column);
    const character = injectedText?.offset ?? documentOffset(insertions, line, dl.columnToOffset(column));
    return { type: "text", position: { line, character }, injectedText };
}

/** A gutter click maps to column 0 of the row, like a line-number click in VS Code. */
export function docPositionAt(
    viewState: EditorViewState,
    gutterW: number,
    localX: number,
    localY: number,
    insertions: LineInsertions = NO_LINE_INSERTIONS,
): { line: number; character: number } {
    const viewLineCount = viewState.getViewLineCount();
    /* v8 ignore start -- unreachable: a TextDocument always has at least one line and a fold header is never hidden, so getViewLineCount() is never 0 */
    if (viewLineCount === 0) return { line: 0, character: 0 };
    /* v8 ignore stop */

    const viewLine = Math.min(viewState.scrollTop + localY, viewLineCount - 1);
    // A view zone row maps to the nearest document line, as in VS Code.
    const logLine = viewState.docLineForViewLine(viewLine);
    const lineContent = viewState.document.getLineContent(logLine);
    const dl = viewState.displayLineFor(composedLineContent(insertions, logLine, lineContent));
    // On a wrapped continuation row, column 0 is the fragment start.
    const fragStartCol = fragmentStartColumn(viewState, dl, insertions, logLine, viewLine);
    const displayCol = fragStartCol + (localX < gutterW ? 0 : localX - gutterW + viewState.scrollLeft);
    let charOffset = documentOffset(insertions, logLine, dl.columnToOffset(displayCol));
    // A click right of a non-last fragment must not drag the cursor to the next row (the
    // boundary offset belongs to it). View zones and empty lines have frag.end = 0.
    const frag = viewState.viewLineRange(viewLine);
    if (frag.end > 0 && frag.end < lineContent.length && charOffset >= frag.end) {
        charOffset = documentOffset(
            insertions,
            logLine,
            dl.columnToOffset(dl.offsetToColumn(composedOffset(insertions, logLine, frag.end)) - 1),
        );
    }
    return { line: logLine, character: charOffset };
}
