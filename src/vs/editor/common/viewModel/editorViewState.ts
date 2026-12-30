import { DisplayLine } from "@tuidom/core/common/displayLine";

import { assertReturnsDefined } from "../../../base/common/assert.ts";
import { Emitter } from "../../../base/common/event.ts";
import type { IDisposable } from "../../../base/common/lifecycle.ts";
import type { IMarkerDecoration } from "../../../platform/markers/common/iMarker.ts";
import type { IFoldingRegion } from "../../contrib/folding/iFoldingRegion.ts";
import type { IMultiCursorFindSession } from "../../contrib/multicursor/iMultiCursorFindSession.ts";
import { EditorAutoIndentStrategy } from "../config/editorOptions.ts";
import type { IPosition } from "../core/iPosition.ts";
import { comparePositions, createPosition, positionsEqual } from "../core/iPosition.ts";
import type { IRange } from "../core/iRange.ts";
import { createRange, rangeContainsPosition } from "../core/iRange.ts";
import type { ISelection } from "../core/iSelection.ts";
import { createCursorSelection, createSelection, isSelectionCollapsed, selectionToRange } from "../core/iSelection.ts";
import type { ITextEdit } from "../core/iTextEdit.ts";
import { compareTextEditsInDocumentOrder, createTextEdit } from "../core/iTextEdit.ts";
import { sortAndMergeSelections } from "../core/sortAndMergeSelections.ts";
import { getWordAtPosition, type IWordAtPosition } from "../core/wordAtPosition.ts";
import { WordCharacterClass, type WordCharacterClassifier } from "../core/wordCharacterClassifier.ts";
import { findWordRangeAt, type IWordRange, USUAL_WORD_CLASSIFIER } from "../core/wordClassification.ts";
import {
    type ICursorEdit,
    type ITypeConfiguration,
    planEnter,
    planTypeElectricChar,
    planTypeWithAutoIndent,
} from "../cursor/cursorTypeEditOperations.ts";
import { EMPTY_WORD_HIGHLIGHT_SET, type IWordHighlightSet } from "../languages/iDocumentHighlightSource.ts";
import {
    EMPTY_LANGUAGE_CONFIGURATION,
    type IResolvedLanguageConfiguration,
} from "../languages/languageConfiguration.ts";
import type { ITextModel } from "../model.ts";
import type { IDocumentContentChange } from "../model/iDocumentContentChange.ts";
import type { IInlineInsertion } from "../model/iInlineInsertion.ts";
import { NO_INLINE_INSERTIONS } from "../model/iInlineInsertion.ts";
import { detectIndentation } from "../model/indentationDetector.ts";
import type { ITextDocument } from "../model/iTextDocument.ts";
import type { IUndoElement } from "../model/iUndoElement.ts";
import { createTextModel } from "../model/textModelAdapter.ts";
import { TrackedRangeStickiness } from "../model/trackedDecorations.ts";
import type { DocumentTokenStore } from "../tokens/documentTokenStore.ts";
import type { LineTokens } from "../tokens/lineTokens.ts";
import type { ISemanticLineTokens } from "../tokens/semanticTokensLines.ts";
import type { SemanticTokensStore } from "../tokens/semanticTokensStore.ts";

import type { IViewZone, ViewLineKind, ViewZoneOwner } from "./iViewZone.ts";
import { LineBreaksCache } from "./lineBreaksCache.ts";
import type { LineInsertions } from "./lineInsertions.ts";
import { composedCaretOffset, composedLineContent, groupLineInsertions } from "./lineInsertions.ts";
import type { ILineOperationResult, ITextToCopy } from "./lineOperations.ts";
import {
    computeCopyLines,
    computeCutEdits,
    computeDeleteLines,
    computeDuplicateSelection,
    computeMoveLines,
    computeTextToCopy,
} from "./lineOperations.ts";
import { LONG_LINE_TRUNCATION_BADGE_WIDTH, STOP_RENDERING_LINE_AFTER } from "./longLineRendering.ts";
import type { ICursorStateComputer } from "./trackedSelections.ts";
import { planTrackedSelections, resolveTrackedSelections } from "./trackedSelections.ts";
import type { IHiddenRange, IViewProjection } from "./viewProjection.ts";
import {
    ArrayProjection,
    buildArrayProjection,
    collectHiddenRanges,
    hiddenRangesEqual,
    IdentityProjection,
    mergeLineChanges,
    shiftHiddenRanges,
} from "./viewProjection.ts";

export type WordWrapMode = "off" | "on" | "wordWrapColumn" | "bounded";

/** The strategies of `vscode.TextEditorRevealType`, plus `bottom` of the `revealLine` command. */
export type RangeRevealType = "default" | "center" | "centerIfOutsideViewport" | "top" | "bottom";

/** Upstream `EditorScroll_.Unit`, vertical: `line` counts document lines, a collapsed fold is one. */
export const EDITOR_SCROLL_UNITS = ["line", "wrappedLine", "page", "halfPage", "editor"] as const;
export type EditorScrollUnit = (typeof EDITOR_SCROLL_UNITS)[number];

/** Parsed `editorScroll` arguments; a negative value is already turned into the opposite direction. */
export interface IEditorScrollArgs {
    readonly direction: 1 | -1;
    readonly unit: EditorScrollUnit;
    readonly value: number;
    readonly revealCursor?: boolean;
    readonly select?: boolean;
}

/** Upstream `CursorMove.RawDirection`, every value of `to`. */
export const CURSOR_MOVE_DIRECTIONS = [
    "left",
    "right",
    "up",
    "down",
    "prevBlankLine",
    "nextBlankLine",
    "wrappedLineStart",
    "wrappedLineEnd",
    "wrappedLineColumnCenter",
    "wrappedLineFirstNonWhitespaceCharacter",
    "wrappedLineLastNonWhitespaceCharacter",
    "viewPortTop",
    "viewPortCenter",
    "viewPortBottom",
    "viewPortIfOutside",
] as const;
export type CursorMoveDirection = (typeof CURSOR_MOVE_DIRECTIONS)[number];

/** Upstream `CursorMove.RawUnit`; without one `up`/`down` go by document lines and `left`/`right` by characters. */
export const CURSOR_MOVE_UNITS = ["line", "wrappedLine", "character", "halfLine", "foldedLine"] as const;
export type CursorMoveUnit = (typeof CURSOR_MOVE_UNITS)[number];

/** Parsed `cursorMove` arguments. */
export interface ICursorMoveArgs {
    readonly to: CursorMoveDirection;
    readonly by?: CursorMoveUnit;
    readonly value: number;
    readonly select: boolean;
}

/** `editor.tabSize` / `editor.insertSpaces` / `editor.detectIndentation`: a baseline for detection, not an order. */
export interface IIndentDefaults {
    readonly tabSize?: number;
    readonly insertSpaces?: boolean;
    readonly detectIndentation?: boolean;
}

interface IViewMarkerDecoration {
    readonly id: string;
    readonly severity: IMarkerDecoration["severity"];
}

/** Ctrl+End: whatever the last line turns out to be. */
const END_OF_DOCUMENT = Number.MAX_SAFE_INTEGER;

/** See {@link EditorViewState.goToPosition}: the requested position and where the cursor waits for it. */
interface IPendingNavigationTarget {
    readonly line: number;
    readonly character: number;
    readonly parkedAt: IPosition;
}

/**
 * What the cached projection was built from. Wrap width and tab size are snapshots, not version
 * counters: wordWrap/viewportWidth/tabSize have many writers, and "don't forget to bump the
 * version" invites bugs. `wrapWidth === -1` means wrap is off.
 */
interface IProjectionCacheEntry {
    readonly projection: IViewProjection;
    /** {@link EditorViewState.contentRevision}, not `versionId`: growth of a document on disk has no version. */
    readonly docVersion: number;
    readonly foldsVersion: number;
    readonly zonesVersion: number;
    readonly wrapInsertionsVersion: number;
    readonly wrapWidth: number;
    readonly tabSize: number;
    /** The collapsed folds the rows were built with: a fold recompute that keeps them is not a rebuild. */
    readonly hidden: readonly IHiddenRange[];
}

/** Rows left under a line revealed near the bottom of the viewport. */
const REVEAL_NEAR_BOTTOM_CONTEXT = 2;

function isLinewisePaste(text: string, pasteOnNewLine: boolean): boolean {
    // Empty text (-1 === -1) passes too, harmlessly: both kinds of paste produce empty edits.
    return pasteOnNewLine && text.indexOf("\n") === text.length - 1;
}

/** The edits of {@link EditorViewState.pasteText} for the given selections. */
export function computePasteEdits(ranges: readonly IRange[], text: string, pasteOnNewLine: boolean): ITextEdit[] {
    const linewise = isLinewisePaste(text, pasteOnNewLine);
    return ranges.map((range) =>
        linewise && positionsEqual(range.start, range.end)
            ? createTextEdit(createRange(range.start.line, 0, range.start.line, 0), text)
            : createTextEdit(range, text),
    );
}

export class EditorViewState {
    private scrollLeftValue = 0;
    private scrollTopValue = 0;

    /** Setters fire {@link onDidChangeView}: damage tracking paints only what's marked, a silent scroll would leave the screen stale. */
    public get scrollLeft(): number {
        return this.scrollLeftValue;
    }

    public set scrollLeft(value: number) {
        // The "wrap ⇒ scrollLeft ≡ 0" invariant is held here, not by checks in every consumer.
        const clamped = this.isWordWrapActive ? 0 : value;
        if (this.scrollLeftValue === clamped) return;
        this.scrollLeftValue = clamped;
        this.fireViewChange();
    }

    public get scrollTop(): number {
        return this.scrollTopValue;
    }

    public set scrollTop(value: number) {
        if (this.scrollTopValue === value) return;
        this.scrollTopValue = value;
        this.fireViewChange();
    }

    public viewportWidth = 80;
    public viewportHeight = 24;
    /** v1 simplification: `wordWrapColumn` behaves like `bounded`, see docs/TODO/WordWrap.md. */
    public wordWrap: WordWrapMode = "off";
    public wordWrapColumn = 80;
    public cursorSurroundingLines = 0;
    /** `editor.autoIndent`: how much of the language {@link insertNewLine} and {@link typeWithAutoIndent} honor. */
    public autoIndent = EditorAutoIndentStrategy.Full;
    /** `editor.autoIndentOnPaste`; honored only with {@link autoIndent} at `Full`. */
    public autoIndentOnPaste = false;
    /** `editor.autoIndentOnPasteWithinString`. */
    public autoIndentOnPasteWithinString = true;
    /** `editor.wordSeparators`: the words of a double click, word navigation, word deletion and Ctrl+D. */
    public wordClassifier = USUAL_WORD_CLASSIFIER;
    /**
     * Not a setting but the result of {@link runDetectIndentation}: {@link indentExplicitlySet}
     * → detection from content → {@link configuredTabSize}.
     */
    public tabSize = 4;
    public insertSpaces = false;
    public configuredTabSize = 4;
    public configuredInsertSpaces = false;
    public detectIndentation = true;
    /** Indentation from `editor.options` (e.g. the stock EditorConfig extension) wins over both detection and config. */
    public indentExplicitlySet = false;
    /**
     * Lives here, not on `EditorElement`: all mutations (keyboard, paste, completion,
     * rename/bulkEdit, `editor.applyEdit`) go through this point. Mutators are no-ops returning
     * `undefined`, like upstream `executeEdits` → `false`; cursor, scroll and folding still work.
     */
    public readOnly = false;
    /**
     * The large-file mode (docs/arch/Editor.md), mirrored from the model by the component: the view skips the
     * passes over every line (the width sweep) and paints only what it shows.
     */
    public isTooLargeForTokenization = false;
    private selectionsValue!: ISelection[];
    /**
     * A function, not a snapshot: the buffer language can change (Save As), and the
     * configuration can arrive later (lazy loading).
     */
    public languageConfigurationSource: (() => IResolvedLanguageConfiguration | undefined) | null = null;

    private readonly onDidChangeCursorPositionEmitter = new Emitter<void>();
    public readonly onDidChangeCursorPosition = this.onDidChangeCursorPositionEmitter.event;
    private readonly onDidChangeViewEmitter = new Emitter<void>();
    public readonly onDidChangeView = this.onDidChangeViewEmitter.event;
    private readonly onDidChangeFollowTailEmitter = new Emitter<void>();
    /** {@link followTail} flipped: by a cursor move, a reload or {@link setFollowTail}. */
    public readonly onDidChangeFollowTail = this.onDidChangeFollowTailEmitter.event;
    private readonly onDidChangeWordHighlightsEmitter = new Emitter<void>();
    /**
     * Not {@link onDidChangeView}: the set changes with every move of the caret and inside edits, and nothing
     * about the viewport changes with it (the listeners there re-request viewport tokens, re-sync folded lenses).
     */
    public readonly onDidChangeWordHighlights = this.onDidChangeWordHighlightsEmitter.event;
    private readonly onDidChangeLinkedEditingRangesEmitter = new Emitter<void>();
    /** Not {@link onDidChangeView}, for the reason of {@link onDidChangeWordHighlights}. */
    public readonly onDidChangeLinkedEditingRanges = this.onDidChangeLinkedEditingRangesEmitter.event;
    private readonly onDidChangeSnippetTabstopRangesEmitter = new Emitter<void>();
    /** Not {@link onDidChangeView}, for the reason of {@link onDidChangeWordHighlights}. */
    public readonly onDidChangeSnippetTabstopRanges = this.onDidChangeSnippetTabstopRangesEmitter.event;
    public get searchMatches(): IRange[] {
        return this.searchMatchesValue;
    }

    public set searchMatches(value: IRange[]) {
        this.searchMatchesValue = value;
        this.fireViewChange();
    }

    /** The occurrences on the frame; computed by `WordHighlighter`, an edit drops them, so they match the text. */
    public get wordHighlights(): IWordHighlightSet {
        return this.wordHighlightsValue;
    }

    public set wordHighlights(value: IWordHighlightSet) {
        if (this.wordHighlightsValue === value) return;
        this.wordHighlightsValue = value;
        this.onDidChangeWordHighlightsEmitter.fire();
    }

    /** The linked ranges on the frame, sorted; kept by `LinkedEditingController`, which tracks them through edits. */
    public get linkedEditingRanges(): readonly IRange[] {
        return this.linkedEditingRangesValue;
    }

    public set linkedEditingRanges(value: readonly IRange[]) {
        this.linkedEditingRangesValue = value;
        this.onDidChangeLinkedEditingRangesEmitter.fire();
    }

    /**
     * The tab stops of the snippet session on the frame, `$0` left out, sorted and not overlapping; kept by
     * `SnippetController2`, which tracks them through edits.
     */
    public get snippetTabstopRanges(): readonly IRange[] {
        return this.snippetTabstopRangesValue;
    }

    public set snippetTabstopRanges(value: readonly IRange[]) {
        this.snippetTabstopRangesValue = value;
        this.onDidChangeSnippetTabstopRangesEmitter.fire();
    }

    /** -1 means no active match. */
    public get currentSearchMatchIndex(): number {
        return this.currentSearchMatchIndexValue;
    }

    public set currentSearchMatchIndex(value: number) {
        if (this.currentSearchMatchIndexValue === value) return;
        this.currentSearchMatchIndexValue = value;
        this.fireViewChange();
    }

    private searchMatchesValue: IRange[] = [];
    private wordHighlightsValue: IWordHighlightSet = EMPTY_WORD_HIGHLIGHT_SET;
    private linkedEditingRangesValue: readonly IRange[] = [];
    private snippetTabstopRangesValue: readonly IRange[] = [];
    private currentSearchMatchIndexValue = -1;
    public readonly document: ITextDocument;
    public foldedRegions: IFoldingRegion[] = [];
    private viewZonesValue: readonly IViewZone[] = [];
    /** Each owner replaces only its set; {@link viewZonesValue} is their sum by anchor. */
    private readonly viewZoneSets = new Map<ViewZoneOwner, readonly IViewZone[]>();
    /** Render must call `tokenStore.tokenizeViewport(top, bottom)` before reading tokens. */
    public tokenStore: DocumentTokenStore | undefined;
    public semanticTokens: SemanticTokensStore | undefined;

    /**
     * The Ctrl+D session lives here so it dies with the view; the logic is in
     * `editor/contrib/multicursor/`, the import is type-only: no runtime common → contrib dependency.
     */
    public multiCursorSession: IMultiCursorFindSession | null = null;

    private projectionCache: IProjectionCacheEntry | null = null;
    /** The edits since the cached projection, merged into one; replayed in place by {@link buildProjection}. */
    private pendingProjectionChange: IDocumentContentChange | null = null;
    /**
     * Counts every content change the view has seen, edits and growth alike. The document's `versionId` is
     * not enough as a cache key: a document on disk appends lines while its index is built without bumping
     * it (it is not modified), and a projection keyed by version kept the old row count — Ctrl+End moved the
     * cursor past the rows the view knew and the screen stayed at the top.
     */
    private contentRevision = 0;
    private foldsVersion = 0;
    private zonesVersion = 0;
    private lineBreaksCacheValue: LineBreaksCache | null = null;
    private inlineInsertionsValue: readonly IInlineInsertion[] = NO_INLINE_INSERTIONS;
    /** Bumped when insertions change how a line wraps: the rows are built from them too. */
    private wrapInsertionsVersion = 0;

    /**
     * Own mutators recompute selections and folds exactly; the
     * {@link remapForDocumentChange} remap would shift them a second time.
     */
    private applyingOwnEdits = false;
    /**
     * Selection ends that ride the end of a document on disk as it grows (docs/arch/Editor.md): the cursors the
     * user put on the last line (follow, `tail -f`, OpenPerformance 4.4 — decided like upstream's Output panel
     * `output.smartScroll`: an explicit move onto the last line turns it on, off it — off) and the ends a reload
     * (flush) clamped because they were past the new end (a document on disk is reloaded with its first chunk
     * only: the end moves on as the index grows, and an end clamped to a provisional last line would otherwise
     * be left in the middle of the file). An end that followed before a flush moves to the new end and follows on:
     * a rotated log (a new file under the same name) is followed like `tail -F`. The set holds the position
     * objects themselves: one the user moves is a new object and drops out. Reset by every explicit cursor move
     * and by the next flush.
     */
    private followingEnds = new WeakSet<IPosition>();
    /**
     * The ends of {@link followingEnds} a flush put there (clamped or carried): they ride the growth of the index
     * too (`isGrowth`), where the new end is still provisional. A cursor the user put on the last line rides only
     * what was appended to the file (`isAppend`): on a provisional end it stays (OpenPerformance 4.3), and Ctrl+End
     * while the index is built is {@link pendingTarget}'s.
     */
    private flushEnds = new WeakSet<IPosition>();
    /** The visible state of the set: on while some cursor rides the end. Its toggle is {@link setFollowTail}. */
    private followTailValue = false;
    /**
     * A Go to Line or Ctrl+End whose line is not indexed yet (the document on disk grows while its index is
     * built, docs/arch/Editor.md): the cursor is parked on the provisional end and carried on with each growth.
     */
    private pendingTarget: IPendingNavigationTarget | null = null;
    private pendingTargetMovedAt = 0;
    /** How often a cursor parked by {@link pendingTarget} moves on with the growth; tests set 0. */
    public growthFollowIntervalMs = 250;
    private readonly docContentSubscription: IDisposable;
    // Stryker disable next-line ArrayDeclaration: the document doesn't know a junk element without an id, getDecorationRange returns null
    private markerDecorationIds: readonly IViewMarkerDecoration[] = [];

    /** `indent` goes in before the first detection: a view built with its configuration detects once, not twice. */
    public constructor(document: ITextDocument, selections?: ISelection[], indent: IIndentDefaults = {}) {
        this.document = document;
        this.docContentSubscription = document.onDidChangeContent((change) => {
            // Before the revision moves (#1098): see LineBreaksCache.
            this.lineBreaksCacheValue?.handleContentChange(change);
            // Stryker disable next-line UpdateOperator: revisions only need to differ, "--" works too
            this.contentRevision++;
            this.pendingProjectionChange =
                this.pendingProjectionChange === null ? change : mergeLineChanges(this.pendingProjectionChange, change);
            if (!this.applyingOwnEdits) this.remapForDocumentChange(change);
        });
        // Not through the setter: the initial cursor is nobody's move, and a one-line first screen would turn follow on.
        this.replaceSelections(selections && selections.length > 0 ? selections : [createCursorSelection(0, 0)]);
        this.applyIndentDefaults(indent);
    }

    /** A missing key keeps the current baseline; a non-positive `tabSize` counts as missing. */
    public applyIndentDefaults(indent: IIndentDefaults): void {
        const tabSize = indent.tabSize ?? 0;
        if (tabSize > 0) this.configuredTabSize = tabSize;
        if (indent.insertSpaces !== undefined) this.configuredInsertSpaces = indent.insertSpaces;
        if (indent.detectIndentation !== undefined) this.detectIndentation = indent.detectIndentation;
        this.runDetectIndentation();
    }

    public dispose(): void {
        this.docContentSubscription.dispose();
        this.setMarkerDecorations([]);
        this.onDidChangeFollowTailEmitter.dispose();
    }

    public get wordPattern(): RegExp | undefined {
        return this.languageConfigurationSource?.()?.wordPattern;
    }

    /** The word by `editor.wordSeparators`. */
    public getConfiguredWordAtPosition(position: IPosition): IWordRange | null {
        return findWordRangeAt(this.wordClassifier, this.document.getLineContent(position.line), position.character);
    }

    /** The word of the document's language; a double click and word navigation go by the separators instead. */
    public getWordAtPosition(position: IPosition): IWordAtPosition | null {
        return getWordAtPosition(this.document, position, this.wordPattern);
    }

    /** Ranges become document decorations and move with the text (upstream `MarkerDecorations.update`). */
    public setMarkerDecorations(decorations: readonly IMarkerDecoration[]): void {
        const ids = this.document.deltaDecorations(
            this.markerDecorationIds.map((decoration) => decoration.id),
            decorations.map((decoration) => ({
                range: this.markerDecorationRange(decoration.range),
                options: {
                    // Stryker disable next-line StringLiteral: the description is for debugging only, as in upstream
                    description: "marker-decoration",
                    stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
                },
            })),
        );
        this.markerDecorationIds = ids.map((id, i) => ({ id, severity: decorations[i].severity }));
    }

    /**
     * Upstream `_createDecorationRange`: the range is clamped to the text, and an empty one inside a line's text
     * covers the word at it (a problem with only a line and column); on an empty line or past the text it stays
     * empty.
     */
    private markerDecorationRange(range: IRange): IRange {
        const lastLine = this.document.lineCount - 1;
        const clamp = (position: IPosition): IPosition => {
            const line = Math.min(Math.max(position.line, 0), lastLine);
            return createPosition(line, Math.min(Math.max(position.character, 0), this.document.getLineLength(line)));
        };
        const start = clamp(range.start);
        const end = clamp(range.end);
        if (!positionsEqual(start, end)) return { start, end };
        const text = this.document.getLineContent(start.line);

        const maxCharacter = text.trimEnd().length || text.length;
        // An empty line has `maxCharacter` 0, so it stays empty too.
        if (end.character >= maxCharacter) return { start, end };
        const word = this.getWordAtPosition(start);
        if (word === null) return { start, end };
        return createRange(start.line, word.start, start.line, word.end);
    }

    public getMarkerDecorations(): IMarkerDecoration[] {
        const result: IMarkerDecoration[] = [];
        for (const { id, severity } of this.markerDecorationIds) {
            // Only the view itself removes its decorations.
            const range = assertReturnsDefined(this.document.getDecorationRange(id));
            result.push({ range, severity });
        }
        return result;
    }

    public get isWordWrapActive(): boolean {
        return this.wordWrap !== "off";
    }

    /** `null` means wrap is off. The scalar doubles as the cache invalidation key; the lower clamp is in {@link computeLineBreakOffsets}. */
    private effectiveWrapWidth(): number | null {
        if (this.wordWrap === "off") return null;
        if (this.wordWrap === "on") return this.viewportWidth;
        return Math.min(this.viewportWidth, this.wordWrapColumn);
    }

    private wrapBreaks(wrapWidth: number): LineBreaksCache {
        // Stryker disable next-line ConditionalExpression: pure memoization, a cache recreated with the same params gives the same result, only slower
        this.lineBreaksCacheValue ??= new LineBreaksCache(this.document, this.tabSize, wrapWidth);
        this.lineBreaksCacheValue.setParams(this.tabSize, wrapWidth);
        this.lineBreaksCacheValue.setInsertions(this.lineInsertions);
        return this.lineBreaksCacheValue;
    }

    /** The only legitimate path from mutators to `document.applyEdits`. */
    private applyDocumentEdits(edits: readonly ITextEdit[]): ReturnType<ITextDocument["applyEdits"]> {
        this.applyingOwnEdits = true;
        try {
            return this.document.applyEdits(edits);
        } finally {
            this.applyingOwnEdits = false;
        }
    }

    /**
     * Remap for a foreign edit (another view, undo/redo, synthetic buffer) is line-based:
     * positions inside the changed range clamp to its end, column drift is accepted.
     */
    private remapForDocumentChange(change: IDocumentContentChange): void {
        const lineDelta = change.newEndLine - change.oldEndLine;

        this.adjustFoldingRegionsForLineChange(change.startLine, change.oldEndLine, lineDelta);

        if (this.continuePendingTarget(change)) return;

        const carried = this.followingEnds;
        // Stryker disable next-line ConditionalExpression,BooleanLiteral,BlockStatement: every carried end is replaced below by a new position, and a reload resets the undo history that could bring an old one back; the reset only drops dead entries early
        if (change.isFlush === true) {
            this.followingEnds = new WeakSet();
            this.flushEnds = new WeakSet();
        }
        const followed: IPosition[] = [];
        let following = false;
        const remapped = this.selectionsValue.map((sel) => {
            let anchor = this.remapPosition(sel.anchor, change, lineDelta);
            let active = this.remapPosition(sel.active, change, lineDelta);
            if (change.isFlush === true) {
                if (carried.has(sel.anchor)) anchor = this.moveToEnd(anchor, change.newEndLine, followed, true);
                else if (sel.anchor.line > change.newEndLine) this.addFlushEnd(anchor);
                if (carried.has(sel.active)) {
                    active = this.moveToEnd(active, change.newEndLine, followed, true);
                    following = true;
                } else if (sel.active.line > change.newEndLine) {
                    this.addFlushEnd(active);
                    following = true;
                }
            } else {
                anchor = this.followEnd(anchor, change, followed);
                active = this.followEnd(active, change, followed);
            }
            return anchor === sel.anchor && active === sel.active
                ? sel
                : { anchor, active, idealColumn: sel.idealColumn };
        });
        // A reload keeps follow on and turns it on when it clamped a cursor past the new end (the QA rule of 4.2).
        if (change.isFlush === true) this.setFollowTailValue(following);
        // Only on a real shift: an idle cursor change would poke the status bar and the extension host.
        if (remapped.some((sel, i) => sel !== this.selectionsValue[i])) {
            this.replaceSelections(remapped);
        }
        // An end that followed the growing document takes the viewport along, as the reload in memory would have.
        if (followed.length > 0) {
            this.ensureCursorVisible();
            return;
        }

        // Edit above the viewport: keep the same lines on screen. With folds and view zones
        // the logical shift ≠ the visual one, and an exact recompute isn't worth its cost.
        if (
            lineDelta !== 0 &&
            this.scrollTopValue > 0 &&
            !this.foldedRegions.some((region) => region.isCollapsed) &&
            this.viewZonesValue.length === 0 &&
            change.oldEndLine < this.scrollTopValue
        ) {
            this.scrollTop = Math.max(0, this.scrollTopValue + lineDelta);
        }
    }

    /**
     * Growth arrives as a change on the last line: `isAppend` — the file grew, `isGrowth` — the index of a document
     * on disk did (both, when the index reads what was appended). A selection end that rides the end moves to the
     * new last line, as `less +F` would show it (see {@link flushEnds} for which growth it rides); any other
     * position is as {@link remapPosition} left it. An edit is never the end moving on: a replacement that ends
     * on the last line of a document in memory leaves a clamped cursor where it is.
     */
    private followEnd(pos: IPosition, change: IDocumentContentChange, followed: IPosition[]): IPosition {
        if (!this.followingEnds.has(pos)) return pos;
        const viaFlush = this.flushEnds.has(pos);
        if (change.isAppend !== true && !(change.isGrowth === true && viaFlush)) return pos;
        return this.moveToEnd(pos, change.newEndLine, followed, viaFlush);
    }

    private moveToEnd(pos: IPosition, line: number, followed: IPosition[], viaFlush: boolean): IPosition {
        const moved = { line, character: Math.min(pos.character, this.document.getLineLength(line)) };
        // Stryker disable next-line ConditionalExpression: an end moved by an append is on a buffer whose every later growth is an append too (a reload starts the sets afresh), so riding `isGrowth` as well changes nothing reachable
        if (viaFlush) this.addFlushEnd(moved);
        else this.followingEnds.add(moved);
        followed.push(moved);
        return moved;
    }

    private addFlushEnd(pos: IPosition): void {
        this.followingEnds.add(pos);
        this.flushEnds.add(pos);
    }

    private remapPosition(pos: IPosition, change: IDocumentContentChange, lineDelta: number): IPosition {
        if (pos.line > change.oldEndLine) {
            return lineDelta === 0 ? pos : { line: pos.line + lineDelta, character: pos.character };
        }
        if (pos.line < change.startLine) return pos;
        const line = Math.min(pos.line, change.newEndLine);
        const character = Math.min(pos.character, this.document.getLineLength(line));
        return line === pos.line && character === pos.character ? pos : { line, character };
    }

    /** The {@link STOP_RENDERING_LINE_AFTER} cap keeps an extremely long line from being O(length) on any path. */
    public displayLineFor(lineContent: string): DisplayLine {
        return new DisplayLine(lineContent, this.tabSize, STOP_RENDERING_LINE_AFTER);
    }

    /**
     * Assignment normalizes via {@link sortAndMergeSelections} and fires the event;
     * mutating the array in place does not. Normalization is here, not in the mutators:
     * there are many writers. The primary one is `selections[0]`, the topmost in the document.
     */
    public get selections(): ISelection[] {
        return this.selectionsValue;
    }

    public set selections(value: readonly ISelection[]) {
        this.replaceSelections(value);
        this.pinCursorsAtEnd();
    }

    /** A selection change that is not the user's: a remap for a foreign edit or growth does not decide follow. */
    private replaceSelections(value: readonly ISelection[]): void {
        this.selectionsValue = sortAndMergeSelections(value);
        this.fireCursorChange();
    }

    /** An explicit move decides follow anew: the cursors on the last line ride the end, nothing else does. */
    private pinCursorsAtEnd(): void {
        this.followingEnds = new WeakSet();
        const atEnd = this.selectionsValue.filter((sel) => this.isCursorAtEnd(sel));
        for (const sel of atEnd) {
            this.followingEnds.add(sel.anchor);
            this.followingEnds.add(sel.active);
        }
        this.setFollowTailValue(atEnd.length > 0);
    }

    /** Some cursor rides the end of the document as it grows; see {@link followingEnds}. */
    public get followTail(): boolean {
        return this.followTailValue;
    }

    /**
     * The toggle command. On: a cursor goes to the end of the document first (like `less +F`), where the next
     * growth picks it up; off: the cursors stay where they are, and the next growth leaves them behind.
     */
    public setFollowTail(value: boolean): void {
        if (!value) {
            this.followingEnds = new WeakSet();
            this.setFollowTailValue(false);
            return;
        }
        if (this.selectionsValue.some((sel) => this.isCursorAtEnd(sel))) {
            this.pinCursorsAtEnd();
            return;
        }
        this.cursorBottom();
    }

    private setFollowTailValue(value: boolean): void {
        if (this.followTailValue === value) return;
        this.followTailValue = value;
        this.onDidChangeFollowTailEmitter.fire();
    }

    /** A cursor (not a range) on the document's last line; the column does not matter. */
    private isCursorAtEnd(sel: ISelection): boolean {
        const lastLine = this.document.lineCount - 1;
        return sel.active.line === lastLine && sel.anchor.line === lastLine;
    }

    private fireCursorChange(): void {
        this.onDidChangeCursorPositionEmitter.fire();
    }

    private fireViewChange(): void {
        this.onDidChangeViewEmitter.fire();
    }

    /** Grows on every fold change, including a region collapsed in place. */
    public get foldStateVersion(): number {
        return this.foldsVersion;
    }

    private bumpFoldsVersion(): void {
        this.foldsVersion++;
        this.fireViewChange();
    }

    /** Fully recomputed on every config change: otherwise turning off `editor.detectIndentation` has nothing to revert to. */
    public runDetectIndentation(): void {
        if (this.indentExplicitlySet) return;
        const defaults = { tabSize: this.configuredTabSize, insertSpaces: this.configuredInsertSpaces };
        const result = this.detectIndentation ? detectIndentation(this.document, defaults) : defaults;
        this.insertSpaces = result.insertSpaces;
        this.tabSize = result.tabSize;
    }

    public get viewZones(): readonly IViewZone[] {
        return this.viewZonesValue;
    }

    /**
     * Cells of the view absent from the document (ghost text, color decorators), set by the view:
     * the cursor reveal measures the caret on the composed line, where it is drawn.
     */
    public get inlineInsertions(): readonly IInlineInsertion[] {
        return this.inlineInsertionsValue;
    }

    public set inlineInsertions(insertions: readonly IInlineInsertion[]) {
        this.inlineInsertionsValue = insertions;
        // Stryker disable next-line ConditionalExpression,UpdateOperator: any version other than the one the rows were built with means a rebuild, and an extra rebuild gives the same rows; a lost bump is covered by "an insertion that overflows the line adds a row"
        if (this.lineBreaksCacheValue?.setInsertions(this.lineInsertions) === true) this.wrapInsertionsVersion++;
    }

    /** {@link inlineInsertions} clamped into the current document, by line. */
    public get lineInsertions(): LineInsertions {
        return groupLineInsertions(this.document, this.inlineInsertions);
    }

    /**
     * Replaces the set of `owner`, the other owners' zones stay. Normalizes: drops empty view zones, clamps anchors
     * to `[-1, lineCount-1]`, merges equal anchors. The same result is a no-op without an event: the setter is called
     * on every diff recompute.
     */
    // Stryker disable next-line StringLiteral: the owner is only a distinct key
    public setViewZones(zones: readonly IViewZone[], owner: ViewZoneOwner = "view"): void {
        this.viewZoneSets.set(
            owner,
            zones
                .filter((zone) => zone.size > 0)
                .map((zone) => ({
                    afterLine: Math.min(Math.max(-1, zone.afterLine), this.document.lineCount - 1),
                    size: zone.size,
                })),
        );
        const normalized = this.mergedViewZones();
        const same =
            normalized.length === this.viewZonesValue.length &&
            normalized.every(
                (zone, i) =>
                    zone.afterLine === this.viewZonesValue[i].afterLine && zone.size === this.viewZonesValue[i].size,
            );
        if (same) return;

        this.viewZonesValue = normalized;
        this.zonesVersion++;
        this.fireViewChange();
    }

    private mergedViewZones(): IViewZone[] {
        const byAnchor = new Map<number, number>();
        for (const zones of this.viewZoneSets.values()) {
            for (const zone of zones) byAnchor.set(zone.afterLine, (byAnchor.get(zone.afterLine) ?? 0) + zone.size);
        }
        return [...byAnchor.entries()].sort((a, b) => a[0] - b[0]).map(([afterLine, size]) => ({ afterLine, size }));
    }

    /** `false` for a line hidden by a collapsed fold. */
    public isLineVisible(line: number): boolean {
        return this.buildProjection().firstRowOfDocLine(line) >= 0;
    }

    /**
     * Upstream `getVisibleRanges`: the document lines whose every row is on screen, from the start of the first to the
     * end of the last, split around collapsed folds. A wrapped line cut by the viewport edge is left out; when no line
     * fits whole (one line taller than the viewport), the line at the top stands in, so the result is never empty.
     */
    public getVisibleRanges(): IRange[] {
        const projection = this.buildProjection();
        const top = this.scrollTop;
        const bottom = top + Math.max(this.viewportHeight, 1);
        // A line's rows are contiguous: the one that still owns the row under the bottom edge is cut.
        const cut = projection.docLineOfRow(bottom);
        const ranges: IRange[] = [];
        let first = -1;
        // Set together with `first`: read only once `first` is.
        let last = 0;
        // No counter loop: a mutant of its bound or step would spin forever (docs/MUTATION.md).
        for (const row of Array.from({ length: bottom - top }, (_, i) => top + i)) {
            const line = projection.docLineOfRow(row);
            // Each fully visible line once, at its first row; a line that starts above the top is cut. A row past the
            // end of the document is line -1, whose first row is -1 too.
            if (projection.firstRowOfDocLine(line) !== row || line === cut) continue;
            if (first < 0) first = line;
            else if (line !== last + 1) {
                // A collapsed fold hides the lines in between.
                ranges.push(this.linesRange(first, last));
                first = line;
            }
            last = line;
        }
        if (first < 0) {
            const line = this.docLineForViewLine(top);
            return [this.linesRange(line, line)];
        }
        ranges.push(this.linesRange(first, last));
        return ranges;
    }

    private linesRange(first: number, last: number): IRange {
        return createRange(first, 0, last, this.document.getLineLength(last));
    }

    public viewLineKind(viewLine: number): ViewLineKind {
        const row = this.buildProjection().docLineOfRow(viewLine);
        if (row === -1) return "none";
        return row >= 0 ? "doc" : "zone";
    }

    public zoneAnchorForViewLine(viewLine: number): number | null {
        return this.buildProjection().zoneRowAt(viewLine)?.anchor ?? null;
    }

    public zoneRowForViewLine(viewLine: number): { anchor: number; offset: number } | null {
        return this.buildProjection().zoneRowAt(viewLine);
    }

    /** For a view zone, its anchor (the visible line above); for a zone before the file start, the first visible line below. */
    public docLineForViewLine(viewLine: number): number {
        const projection = this.buildProjection();
        return projection.docLineOfRow(this.nearestDocRow(projection, viewLine));
    }

    /** The row itself or the closest document row: above first, then below. */
    private nearestDocRow(projection: IViewProjection, viewLine: number): number {
        // Stryker disable next-line ArithmeticOperator: past the view docLineOfRow is -1, so a start past the end still scans down to the last document row
        const clamped = Math.min(Math.max(0, viewLine), projection.rowCount - 1);
        for (let row = clamped; row >= 0; row--) {
            if (projection.docLineOfRow(row) >= 0) return row;
        }
        // Stryker disable next-line ArithmeticOperator,EqualityOperator: the rows up to `clamped` were just seen to be zones, and past the view docLineOfRow is -1: extra iterations change nothing
        for (let row = clamped + 1; row < projection.rowCount; row++) {
            if (projection.docLineOfRow(row) >= 0) return row;
        }
        /* v8 ignore start -- unreachable: a document is never empty, the view has at least one doc line */
        return 0;
        /* v8 ignore stop */
    }

    public setFoldingRegions(regions: IFoldingRegion[]): void {
        this.foldedRegions = regions;
        this.bumpFoldsVersion();
    }

    /**
     * For a recompute, which arrives after a delay: the cursor is brought back only if the new regions hid it
     * or pushed it off the screen. A view scrolled away from the cursor (the wheel, `revealRange`) stays.
     */
    public applyRecomputedFoldingRegions(regions: IFoldingRegion[]): void {
        const wasOnScreen = this.isPrimaryCursorOnScreen();
        this.setFoldingRegions(regions);
        const isHidden = this.logicalToVisualLine(this.primaryCursorLine) < 0;
        if (isHidden || (wasOnScreen && !this.isPrimaryCursorOnScreen())) this.ensurePrimaryCursorVisible();
    }

    private isPrimaryCursorOnScreen(): boolean {
        const row = this.viewLineForPosition(this.primaryCursorLine, this.primaryCursorColumn);
        return row >= this.scrollTop && row < this.scrollTop + this.viewportHeight;
    }

    public toggleFold(line: number): void {
        for (const region of this.foldedRegions) {
            if (region.startLine === line) {
                region.isCollapsed = !region.isCollapsed;
                this.bumpFoldsVersion();
                this.reconcileHiddenCursors();
                return;
            }
        }
    }

    /** "Innermost" is the candidate with the largest `startLine`. */
    private innermostRegionContaining(
        line: number,
        accept: (region: IFoldingRegion) => boolean,
    ): IFoldingRegion | undefined {
        let best: IFoldingRegion | undefined;
        for (const region of this.foldedRegions) {
            const covers = region.startLine <= line && line <= region.endLine && accept(region);
            if (covers && (best === undefined || region.startLine > best.startLine)) {
                best = region;
            }
        }
        return best;
    }

    public foldingRegionContaining(line: number): IFoldingRegion | undefined {
        return this.innermostRegionContaining(line, () => true);
    }

    public foldRegionContaining(line: number): void {
        const target = this.innermostRegionContaining(line, (region) => !region.isCollapsed);
        if (target !== undefined) {
            target.isCollapsed = true;
            this.bumpFoldsVersion();
            this.reconcileHiddenCursors();
        }
    }

    public unfoldRegionContaining(line: number): void {
        const target = this.innermostRegionContaining(line, (region) => region.isCollapsed);
        if (target !== undefined) {
            target.isCollapsed = false;
            this.bumpFoldsVersion();
        }
    }

    public toggleFoldContaining(line: number): void {
        const region = this.foldingRegionContaining(line);
        if (region !== undefined) {
            region.isCollapsed = !region.isCollapsed;
            this.bumpFoldsVersion();
            this.reconcileHiddenCursors();
        }
    }

    public foldAll(): void {
        for (const region of this.foldedRegions) {
            region.isCollapsed = true;
        }
        this.bumpFoldsVersion();
        this.reconcileHiddenCursors();
    }

    public unfoldAll(): void {
        for (const region of this.foldedRegions) {
            region.isCollapsed = false;
        }
        this.bumpFoldsVersion();
    }

    public foldRecursively(line: number): void {
        this.setCollapsedRecursively(line, true);
    }

    public unfoldRecursively(line: number): void {
        this.setCollapsedRecursively(line, false);
    }

    private setCollapsedRecursively(line: number, collapsed: boolean): void {
        const root = this.foldingRegionContaining(line);
        if (root === undefined) return;
        for (const region of this.foldedRegions) {
            if (region.startLine >= root.startLine && region.endLine <= root.endLine) {
                region.isCollapsed = collapsed;
            }
        }
        this.bumpFoldsVersion();
        if (collapsed) this.reconcileHiddenCursors();
    }

    public foldLevel(level: number): void {
        for (const region of this.foldedRegions) {
            region.isCollapsed = this.regionNestingLevel(region) >= level;
        }
        this.bumpFoldsVersion();
        this.reconcileHiddenCursors();
    }

    /** 1-based. */
    private regionNestingLevel(region: IFoldingRegion): number {
        let level = 1;
        for (const other of this.foldedRegions) {
            if (other === region) continue;
            if (other.startLine <= region.startLine && region.endLine <= other.endLine) {
                level++;
            }
        }
        return level;
    }

    public gotoNextFold(line: number): void {
        let target: IFoldingRegion | undefined;
        for (const region of this.foldedRegions) {
            if (region.startLine > line && (target === undefined || region.startLine < target.startLine)) {
                target = region;
            }
        }
        if (target !== undefined) this.goToPosition(target.startLine, 0);
    }

    public gotoPreviousFold(line: number): void {
        let target: IFoldingRegion | undefined;
        for (const region of this.foldedRegions) {
            if (region.startLine < line && (target === undefined || region.startLine > target.startLine)) {
                target = region;
            }
        }
        if (target !== undefined) this.goToPosition(target.startLine, 0);
    }

    /** The outermost one: its header is always visible. */
    private outermostCollapsedRegionHiding(line: number): IFoldingRegion | undefined {
        let best: IFoldingRegion | undefined;
        for (const region of this.foldedRegions) {
            if (region.isCollapsed && region.startLine < line && line <= region.endLine) {
                if (best === undefined || region.startLine < best.startLine) best = region;
            }
        }
        return best;
    }

    /** A cursor hidden by a fold moves to the region header, as in upstream. */
    private reconcileHiddenCursors(): void {
        const previous = this.selections;
        // Compare BEFORE assigning: the setter merges selections, so afterwards the lengths
        // may differ and an index-wise comparison would lie.
        const mapped = previous.map((sel) => {
            if (this.logicalToVisualLine(sel.active.line) >= 0) return sel;
            const region = this.outermostCollapsedRegionHiding(sel.active.line);
            /* v8 ignore start -- defensive: fold ops only hide valid document lines, which are always inside a collapsed region here */
            if (region === undefined) return sel;
            /* v8 ignore stop */
            const char = Math.min(sel.active.character, this.document.getLineLength(region.startLine));
            return createCursorSelection(region.startLine, char);
        });
        if (!mapped.some((sel, i) => sel !== previous[i])) return;
        this.selections = mapped;
        this.ensureCursorVisible();
    }

    /**
     * Upstream `EditorScroll`, vertically: scrolls without moving the cursor, unless `revealCursor` brings the
     * primary cursor into the new viewport (the other cursors go, as upstream). No scrolling past the last line.
     */
    public editorScroll(args: IEditorScrollArgs): void {
        this.scrollTop = Math.min(this.maxScrollTop, Math.max(0, this.desiredScrollTop(args)));
        if (args.revealCursor === true) this.movePrimaryCursorIntoViewport(args.select === true);
    }

    /** The terminal does not scroll past the last line. */
    public get maxScrollTop(): number {
        return Math.max(0, this.getViewLineCount() - this.viewportHeight);
    }

    /** Upstream `cursorConfig.pageSize` is the viewport less two lines; ours is less one. */
    private get pageSize(): number {
        return Math.max(1, this.viewportHeight - 1);
    }

    /** `cursorSurroundingLines`, capped at half the viewport: otherwise the edges would meet and push the cursor out. */
    private get cursorMargin(): number {
        return Math.max(0, Math.min(this.cursorSurroundingLines, Math.floor((this.viewportHeight - 1) / 2)));
    }

    private desiredScrollTop({ direction, unit, value }: IEditorScrollArgs): number {
        switch (unit) {
            case "line":
                return this.logicalToVisualLine(this.visibleLineAway(this.firstLineOnScreen(), direction, value));
            case "editor":
                return direction === 1 ? Number.MAX_SAFE_INTEGER : 0;
            case "page":
                return this.scrollTop + direction * this.pageSize * value;
            case "halfPage":
                return this.scrollTop + direction * Math.round(this.pageSize / 2) * value;
            case "wrappedLine":
                return this.scrollTop + direction * value;
        }
    }

    /**
     * Upstream counts from the first view line whose row is on screen: under wrap, the line of the top row even when
     * it starts above. A view zone at the top gives way to the line below it.
     */
    private firstLineOnScreen(): number {
        const projection = this.buildProjection();
        // Stryker disable next-line EqualityOperator: past the view docLineOfRow is -1, one more row changes nothing
        for (let row = this.scrollTop; row < projection.rowCount; row++) {
            const line = projection.docLineOfRow(row);
            if (line >= 0) return line;
        }
        // A view zone after the last line, taller than the viewport, fills the screen: its anchor stands in.
        return this.docLineForViewLine(this.scrollTop);
    }

    /** `count` visible lines away, stopping at the document edge: a collapsed fold counts as its header. */
    private visibleLineAway(from: number, direction: 1 | -1, count: number): number {
        let line = from;
        for (let i = 0; i < count; i++) {
            const next = direction === 1 ? this.nextVisibleLine(line) : this.previousVisibleLine(line);
            if (next < 0) break;
            line = next;
        }
        return line;
    }

    private movePrimaryCursorIntoViewport(inSelectionMode: boolean): void {
        this.selections = [this.selectionInViewport(this.selections[0], inSelectionMode)];
    }

    /**
     * Upstream `findPositionInViewportIfOutside`: the cursor goes to the nearest row of {@link cursorRows}, keeping its
     * column. Upstream also keeps it off the last row without padding.
     */
    private selectionInViewport(sel: ISelection, inSelectionMode: boolean): ISelection {
        const row = this.viewLineForPosition(sel.active.line, sel.active.character);
        const { first, last } = this.cursorRows();
        const targetRow = Math.min(last, Math.max(first, row));
        if (targetRow === row) return sel;
        const landing = this.landOnRow(
            this.nearestDocRow(this.buildProjection(), targetRow),
            Math.max(0, this.idealColumnOf(sel) - this.viewLineStartColumn(row)),
        );
        return this.buildSelection(sel, landing.line, landing.character, landing.idealColumn, inSelectionMode);
    }

    /**
     * The rows where {@link revealPosition} leaves the viewport alone: inside the `cursorSurroundingLines` margins, but
     * from the very top at the start of the document; with no margin, the whole viewport. A view zone at the top edge
     * gives way to the document row below it: upstream counts only lines. At the bottom edge nearestDocRow looks above
     * by itself.
     */
    private cursorRows(margin = this.cursorMargin): { first: number; last: number } {
        const last = this.scrollTop + this.viewportHeight - 1 - margin;
        const projection = this.buildProjection();
        let first = this.scrollTop === 0 ? 0 : this.scrollTop + margin;
        // Stryker disable next-line EqualityOperator: one row past `last` is clamped back to `last` by the callers
        while (projection.docLineOfRow(first) < 0 && first < last) first++;
        return { first, last };
    }

    public getViewLineCount(): number {
        return this.buildProjection().rowCount;
    }

    public getViewLine(visualLineNumber: number): string {
        const logicalLine = this.visualToLogicalLine(visualLineNumber);
        if (logicalLine < 0 || logicalLine >= this.document.lineCount) {
            return "";
        }
        return this.document.getLineContent(logicalLine);
    }

    /** Doesn't tokenize: render must call `tokenStore.tokenizeViewport(...)` first. */
    public getViewLineTokens(visualLineNumber: number): LineTokens | undefined {
        if (!this.tokenStore) return undefined;
        const logicalLine = this.visualToLogicalLine(visualLineNumber);
        if (logicalLine < 0 || logicalLine >= this.document.lineCount) {
            return undefined;
        }
        return this.tokenStore.getLineTokens(logicalLine);
    }

    public getViewLineSemanticTokens(visualLineNumber: number): ISemanticLineTokens | undefined {
        if (!this.semanticTokens) return undefined;
        return this.semanticTokens.getLineTokens(this.visualToLogicalLine(visualLineNumber));
    }

    /** -1 means the line is hidden by a fold. */
    public logicalToVisualLine(logicalLine: number): number {
        return this.buildProjection().firstRowOfDocLine(logicalLine);
    }

    /** -1 both out of bounds and on a view zone row: {@link viewLineKind} tells them apart, {@link docLineForViewLine} gives the nearest line. */
    public visualToLogicalLine(visualLine: number): number {
        const row = this.buildProjection().docLineOfRow(visualLine);
        return row >= 0 ? row : -1;
    }

    /** `[start, end)`; `{0, 0}` for view zones and outside the view. */
    public viewLineRange(viewLine: number): { start: number; end: number } {
        const projection = this.buildProjection();
        const doc = projection.docLineOfRow(viewLine);
        if (doc < 0) return { start: 0, end: 0 };
        const start = projection.startOffsetOfRow(viewLine);
        // A line's fragments are contiguous (a view zone only goes after the last one).
        const end =
            projection.docLineOfRow(viewLine + 1) === doc
                ? projection.startOffsetOfRow(viewLine + 1)
                : this.document.getLineLength(doc);
        return { start, end };
    }

    public viewLineStartColumn(viewLine: number): number {
        const projection = this.buildProjection();
        const start = projection.startOffsetOfRow(viewLine);
        if (!start) return 0;
        const content = this.document.getLineContent(projection.docLineOfRow(viewLine));
        return this.displayLineFor(content).offsetToColumn(start);
    }

    /** An offset on a fragment boundary maps to the NEXT row (no cursor affinity, v1 simplification, see docs/TODO/WordWrap.md). */
    public viewLineForPosition(line: number, character: number): number {
        const projection = this.buildProjection();
        let row = projection.firstRowOfDocLine(line);
        while (projection.docLineOfRow(row + 1) === line && projection.startOffsetOfRow(row + 1) <= character) {
            row++;
        }
        return row;
    }

    public getSelectedText(): string {
        const sel = this.selections[0];
        if (isSelectionCollapsed(sel)) {
            return "";
        }
        return this.document.getTextInRange(selectionToRange(sel));
    }

    /** For multi-cursor Copy/Cut: with only the primary one, Cut would delete more than it copied. */
    public getSelectedTexts(): string[] {
        return this.selections.map((sel) =>
            isSelectionCollapsed(sel) ? "" : this.document.getTextInRange(selectionToRange(sel)),
        );
    }

    public insertText(text: string): IUndoElement | undefined {
        return this.type(text);
    }

    public type(text: string): IUndoElement | undefined {
        return this.typeEach(() => text);
    }

    /** Each cursor gets its own text: Tab pads with spaces to ITS OWN tab stop. */
    private typeEach(textFor: (range: IRange) => string): IUndoElement | undefined {
        if (this.readOnly) return undefined;
        const beforeSelections = this.cloneSelections();
        const versionBefore = this.document.versionId;
        const edits = this.buildEditsFromSelections(textFor);
        const { appliedVersion, inverseEdits } = this.applyDocumentEdits(edits);
        this.adjustFoldingRegionsForEdits(edits);
        this.selections = this.selectionsAfterEdits(inverseEdits);
        this.ensureCursorVisible();
        return {
            label: "type",
            versionBefore,
            versionAfter: appliedVersion,
            forwardEdits: edits,
            backwardEdits: inverseEdits,
            beforeSelections,
            afterSelections: this.cloneSelections(),
        };
    }

    /** The cursor lands between `text` and `close`; the caller decides whether to close (`planAutoClose`). `close` is single-line. */
    public typeWithAutoClose(text: string, close: string): IUndoElement | undefined {
        return this.applyCursorEdits((_model, ranges) =>
            ranges.map((range) => ({
                range,
                text: text + close,
                cursorLineDelta: 0,
                cursorColumnDelta: -close.length,
            })),
        );
    }

    /** The document doesn't change, so no undo step. The caller ensures the precondition "this char is under the cursor". */
    public typeOverClosingChar(): void {
        this.selections = this.selections.map((sel) =>
            createCursorSelection(sel.active.line, sel.active.character + 1),
        );
        this.ensureCursorVisible();
    }

    public surroundSelections(open: string, close: string): IUndoElement | undefined {
        if (this.readOnly) return undefined;
        const beforeSelections = this.cloneSelections();
        const versionBefore = this.document.versionId;
        const sorted = this.sortedSelections();

        const edits: ITextEdit[] = [];
        for (const sel of sorted) {
            const range = selectionToRange(sel);
            edits.push(
                createTextEdit(
                    createRange(range.start.line, range.start.character, range.start.line, range.start.character),
                    open,
                ),
            );
            edits.push(
                createTextEdit(
                    createRange(range.end.line, range.end.character, range.end.line, range.end.character),
                    close,
                ),
            );
        }
        const { appliedVersion, inverseEdits } = this.applyDocumentEdits(edits);
        // Stryker disable next-line CallExpression: surrounding with single-line tokens
        // doesn't change the line count, fold bounds have nowhere to move
        this.adjustFoldingRegionsForEdits(edits);

        // Tokens are single-line: drift is column-only, the shift accumulates per line in document order.
        const lineDelta = new Map<number, number>();
        const remapped: ISelection[] = [];
        for (const sel of sorted) {
            const range = selectionToRange(sel);
            const startChar = range.start.character + (lineDelta.get(range.start.line) ?? 0) + open.length;
            const endChar =
                range.end.character +
                (lineDelta.get(range.end.line) ?? 0) +
                (range.end.line === range.start.line ? open.length : 0);
            // Stryker disable next-line EqualityOperator: for a collapsed selection (equality)
            // both branches build the same empty position pair, the direction is indistinguishable
            const ltr = comparePositions(sel.anchor, sel.active) <= 0;
            remapped.push(
                ltr
                    ? createSelection(range.start.line, startChar, range.end.line, endChar)
                    : createSelection(range.end.line, endChar, range.start.line, startChar),
            );
            lineDelta.set(range.start.line, (lineDelta.get(range.start.line) ?? 0) + open.length);
            lineDelta.set(range.end.line, (lineDelta.get(range.end.line) ?? 0) + close.length);
        }
        this.selections = remapped;
        this.ensureCursorVisible();
        return {
            label: "surround",
            versionBefore,
            versionAfter: appliedVersion,
            forwardEdits: edits,
            backwardEdits: inverseEdits,
            beforeSelections,
            afterSelections: this.cloneSelections(),
        };
    }

    /**
     * Selections afterwards follow upstream `editor.executeEdits`: `computeCursorState` assigns them
     * (inverse edits in `edits` order); without it or on `null` the previous ones follow the
     * edits. No cursor per edit: there are several edits but one cursor.
     */
    public applyEdits(
        edits: readonly ITextEdit[],
        label: string,
        computeCursorState?: ICursorStateComputer,
    ): IUndoElement | undefined {
        if (this.readOnly || edits.length === 0) return undefined;
        const beforeSelections = this.cloneSelections();
        const versionBefore = this.document.versionId;
        // Document order is the order in which the document returns inverse edits.
        const order = edits.map((_, i) => i).sort((a, b) => compareTextEditsInDocumentOrder(edits[a], edits[b]));
        const sorted = order.map((i) => edits[i]);
        const tracked = planTrackedSelections(this.document, sorted, this.selections);
        const { appliedVersion, inverseEdits } = this.applyDocumentEdits(edits);
        this.adjustFoldingRegionsForEdits(edits);
        // Stryker disable next-line ArrayDeclaration: order is a permutation of edits indices, every slot is overwritten
        const inverseInInputOrder: ITextEdit[] = [];
        order.forEach((input, k) => (inverseInInputOrder[input] = inverseEdits[k]));
        this.selections =
            computeCursorState?.(inverseInInputOrder) ?? resolveTrackedSelections(tracked, sorted, inverseEdits);
        this.ensureCursorVisible();
        return {
            label,
            versionBefore,
            versionAfter: appliedVersion,
            forwardEdits: edits,
            backwardEdits: inverseEdits,
            beforeSelections,
            afterSelections: this.cloneSelections(),
        };
    }

    /** Enter at every cursor, by `autoIndent` and the rules of the language. */
    public insertNewLine(
        language: IResolvedLanguageConfiguration = EMPTY_LANGUAGE_CONFIGURATION,
    ): IUndoElement | undefined {
        const config = this.typeConfiguration(language);
        return this.applyCursorEdits((model, ranges) => ranges.map((range) => planEnter(config, model, range)));
    }

    /**
     * Types `char` where it moves the line to another indentation by the rules of the language (Lua `end`), with
     * `close` after the cursor. `undefined`: it moves nothing, or not at every cursor, and nothing is typed.
     */
    public typeWithAutoIndent(
        char: string,
        close: string,
        language: IResolvedLanguageConfiguration,
    ): IUndoElement | undefined {
        // Stryker disable next-line ConditionalExpression,EqualityOperator,LogicalOperator: the planner gives the same answer, only after preparing the model and tokenizing the line on every key
        if (this.autoIndent < EditorAutoIndentStrategy.Full || language.indentationRules === undefined)
            return undefined;
        const config = this.typeConfiguration(language);
        return this.applyCursorEdits((model, ranges) => planTypeWithAutoIndent(config, model, ranges, char, close));
    }

    /**
     * Types `char` where it completes a closing bracket first on its line: the line goes under the one with the
     * opening bracket. `undefined`: it does not, and nothing is typed.
     */
    public typeElectricChar(char: string, language: IResolvedLanguageConfiguration): IUndoElement | undefined {
        const config = this.typeConfiguration(language);
        return this.applyCursorEdits((model, ranges) => planTypeElectricChar(config, model, ranges, char));
    }

    /** The document with its tokens as the 1-based model of the upstream code. */
    public get textModel(): ITextModel {
        return this.tokenStore?.textModel ?? createTextModel(this.document, undefined);
    }

    public typeConfiguration(language: IResolvedLanguageConfiguration): ITypeConfiguration {
        return { autoIndent: this.autoIndent, tabSize: this.tabSize, insertSpaces: this.insertSpaces, language };
    }

    /** An edit per selection, planned in document order; the cursor of each goes where its edit says. */
    private applyCursorEdits(
        planEdits: (model: ITextModel, ranges: readonly IRange[]) => readonly ICursorEdit[] | null,
    ): IUndoElement | undefined {
        if (this.readOnly) return undefined;
        const planned = planEdits(this.textModel, this.sortedSelections().map(selectionToRange));
        if (planned === null) return undefined;
        const beforeSelections = this.cloneSelections();
        const versionBefore = this.document.versionId;
        const plans: ICursorEdit[] = [];
        for (const plan of planned) {
            // An edit may take the leading whitespace of its line along: a second cursor there is dropped, as
            // upstream drops a cursor whose edit overlaps another one's.
            const previous = plans.at(-1);
            if (previous !== undefined && comparePositions(plan.range.start, previous.range.end) < 0) continue;
            plans.push(plan);
        }
        const edits = plans.map((plan) => createTextEdit(plan.range, plan.text));
        const { appliedVersion, inverseEdits } = this.applyDocumentEdits(edits);
        this.adjustFoldingRegionsForEdits(edits);
        this.selections = this.selectionsAfterEdits(inverseEdits).map(({ active }, i) =>
            createCursorSelection(
                active.line + plans[i].cursorLineDelta,
                active.character + plans[i].cursorColumnDelta,
            ),
        );
        this.ensureCursorVisible();
        return {
            label: "type",
            versionBefore,
            versionAfter: appliedVersion,
            forwardEdits: edits,
            backwardEdits: inverseEdits,
            beforeSelections,
            afterSelections: this.cloneSelections(),
        };
    }

    public deleteLeft(): IUndoElement | undefined {
        if (this.readOnly) return undefined;
        const edits: ITextEdit[] = [];

        for (const sel of this.sortedSelections()) {
            const range = selectionToRange(sel);
            if (range.start.line === range.end.line && range.start.character === range.end.character) {
                const pos = sel.active;
                if (pos.character > 0) {
                    const lineContent = this.document.getLineContent(pos.line);
                    const dl = this.displayLineFor(lineContent);
                    let prevOffset: number;
                    if (pos.character >= lineContent.length) {
                        /* v8 ignore start -- the `: 0` arm is unreachable: this branch needs pos.character > 0 AND >= line length, so the line is non-empty and always has slots */
                        prevOffset = dl.slots.length > 0 ? dl.slots[dl.slots.length - 1].offset : 0;
                        /* v8 ignore stop */
                    } else {
                        const slotIndex = dl.slotIndexAtOffset(pos.character);
                        prevOffset = slotIndex > 0 ? dl.slots[slotIndex - 1].offset : 0;
                    }
                    edits.push(createTextEdit(createRange(pos.line, prevOffset, pos.line, pos.character), ""));
                } else if (pos.line > 0) {
                    const prevLineLen = this.document.getLineLength(pos.line - 1);
                    edits.push(createTextEdit(createRange(pos.line - 1, prevLineLen, pos.line, 0), ""));
                }
            } else {
                edits.push(createTextEdit(range, ""));
            }
        }

        if (edits.length > 0) {
            const beforeSelections = this.cloneSelections();
            const versionBefore = this.document.versionId;
            const { appliedVersion, inverseEdits } = this.applyDocumentEdits(edits);
            this.adjustFoldingRegionsForEdits(edits);
            this.selections = this.selectionsAfterEdits(inverseEdits);
            this.ensureCursorVisible();
            return {
                label: "deleteLeft",
                versionBefore,
                versionAfter: appliedVersion,
                forwardEdits: edits,
                backwardEdits: inverseEdits,
                beforeSelections,
                afterSelections: this.cloneSelections(),
            };
        }

        return undefined;
    }

    public cursorLeft(inSelectionMode = false): void {
        this.selections = this.selections.map((sel) =>
            this.moveToPosition(sel, this.leftOf(sel.active), inSelectionMode),
        );
        this.ensureCursorVisible();
    }

    public cursorRight(inSelectionMode = false): void {
        this.selections = this.selections.map((sel) =>
            this.moveToPosition(sel, this.rightOf(sel.active), inSelectionMode),
        );
        this.ensureCursorVisible();
    }

    /** One grapheme to the left, onto the end of the previous visible line from a line start; `null` at the start. */
    private leftOf(pos: IPosition): IPosition | null {
        if (pos.character > 0) {
            const lineContent = this.document.getLineContent(pos.line);
            const dl = this.displayLineFor(lineContent);
            if (pos.character >= lineContent.length) {
                // The line is not empty here, so it has a last grapheme.
                return createPosition(pos.line, dl.slots[dl.slots.length - 1].offset);
            }
            const slotIndex = dl.slotIndexAtOffset(pos.character);
            return createPosition(pos.line, slotIndex > 0 ? dl.slots[slotIndex - 1].offset : 0);
        }
        const prevVisible = this.previousVisibleLine(pos.line);
        if (prevVisible < 0) return null;
        return createPosition(prevVisible, this.document.getLineLength(prevVisible));
    }

    /** One grapheme to the right, onto the start of the next visible line from a line end; `null` at the end. */
    private rightOf(pos: IPosition): IPosition | null {
        const lineLen = this.document.getLineLength(pos.line);
        if (pos.character < lineLen) {
            const dl = this.displayLineFor(this.document.getLineContent(pos.line));
            const slotIndex = dl.slotIndexAtOffset(pos.character);
            const next = slotIndex >= 0 && slotIndex < dl.slots.length - 1 ? dl.slots[slotIndex + 1].offset : lineLen;
            return createPosition(pos.line, next);
        }
        const nextVisible = this.nextVisibleLine(pos.line);
        if (nextVisible === -1) return null;
        return createPosition(nextVisible, 0);
    }

    /** `null` keeps the selection; the ideal column is the display column of the new position. */
    private moveToPosition(sel: ISelection, pos: IPosition | null, inSelectionMode: boolean): ISelection {
        if (pos === null) return sel;
        const dl = this.displayLineFor(this.document.getLineContent(pos.line));
        return this.buildSelection(sel, pos.line, pos.character, dl.offsetToColumn(pos.character), inSelectionMode);
    }

    /** Keeps idealColumn: vertical navigation preserves it. */
    public cursorUp(inSelectionMode = false): void {
        this.selections = this.selections.map((sel) => this.moveVertically(sel, -1, inSelectionMode));
        this.ensureCursorVisible();
    }

    /** Keeps idealColumn: vertical navigation preserves it. */
    public cursorDown(inSelectionMode = false): void {
        this.selections = this.selections.map((sel) => this.moveVertically(sel, 1, inSelectionMode));
        this.ensureCursorVisible();
    }

    private moveVertically(sel: ISelection, direction: 1 | -1, inSelectionMode: boolean): ISelection {
        const step = this.stepPositionVertically(sel.active, this.idealColumnOf(sel), direction);
        if (step === null) return sel;
        return this.buildSelection(sel, step.line, step.character, step.idealColumn, inSelectionMode);
    }

    /**
     * With wrap, steps by visual ROWS. The sticky column is kept relative to the fragment start
     * (`idealAbs − startCol`), while the returned `idealColumn` is absolute again: the next step
     * subtracts the start column and gets the same relative one. `null` means the view edge.
     */
    private stepPositionVertically(
        pos: IPosition,
        idealAbs: number,
        direction: 1 | -1,
    ): { line: number; character: number; idealColumn: number } | null {
        const currentRow = this.viewLineForPosition(pos.line, pos.character);
        if (currentRow < 0) {
            // Cursor on a hidden line (before reconcileHiddenCursors): land line by line.
            const fallbackLine = direction === -1 ? this.previousVisibleLine(pos.line) : this.nextVisibleLine(pos.line);
            if (fallbackLine < 0) return null;
            const dl = this.displayLineFor(this.document.getLineContent(fallbackLine));
            return { line: fallbackLine, character: dl.columnToOffset(idealAbs), idealColumn: idealAbs };
        }

        const projection = this.buildProjection();
        let targetRow = currentRow + direction;
        // Zone rows are skipped; past the view docLineOfRow is -1 and the bounds check below answers.
        // Stryker disable next-line EqualityOperator: one step past the end is -1 as well, the bounds check below answers the same
        while (targetRow >= 0 && targetRow < projection.rowCount && projection.docLineOfRow(targetRow) < 0) {
            targetRow += direction;
        }
        if (targetRow < 0 || targetRow >= projection.rowCount) return null;

        const idealInRow = Math.max(0, idealAbs - this.viewLineStartColumn(currentRow));
        return this.landOnRow(targetRow, idealInRow);
    }

    /** On a non-last fragment, clamps to the last grapheme: the boundary offset belongs to the next row. */
    private landOnRow(targetRow: number, idealInRow: number): { line: number; character: number; idealColumn: number } {
        const targetLine = this.buildProjection().docLineOfRow(targetRow);
        const targetStartCol = this.viewLineStartColumn(targetRow);
        const targetDl = this.displayLineFor(this.document.getLineContent(targetLine));
        const range = this.viewLineRange(targetRow);
        const isLastFragment = range.end === this.document.getLineLength(targetLine);
        let landingCol = targetStartCol + idealInRow;
        if (!isLastFragment) {
            landingCol = Math.min(landingCol, targetDl.offsetToColumn(range.end) - 1);
        }
        return {
            line: targetLine,
            character: targetDl.columnToOffset(landingCol),
            idealColumn: targetStartCol + idealInRow,
        };
    }

    public cursorTop(inSelectionMode = false): void {
        this.selections = this.selections.map((sel) => {
            return this.buildSelection(sel, 0, 0, 0, inSelectionMode);
        });
        this.ensureCursorVisible();
    }

    public cursorBottom(inSelectionMode = false): void {
        const lastLine = this.document.lineCount - 1;
        const lastChar = this.document.getLineLength(lastLine);
        const dl = this.displayLineFor(this.document.getLineContent(lastLine));
        const idealCol = dl.offsetToColumn(lastChar);
        this.selections = this.selections.map((sel) => {
            return this.buildSelection(sel, lastLine, lastChar, idealCol, inSelectionMode);
        });
        this.reconcileHiddenCursors();
        this.ensureCursorVisible();
        // The end of a document whose index is still being built is provisional: the cursor keeps going there.
        this.pendingTarget = inSelectionMode
            ? null
            : { line: END_OF_DOCUMENT, character: END_OF_DOCUMENT, parkedAt: createPosition(lastLine, lastChar) };
        this.pendingTargetMovedAt = Date.now();
    }

    /** Smart home, as in upstream: indentation ↔ column 0. */
    public cursorHome(inSelectionMode = false): void {
        this.selections = this.selections.map((sel) => {
            const content = this.document.getLineContent(sel.active.line);
            // On a wrapped continuation row, go to the fragment start; no smart home from a
            // continuation (v1 simplification, docs/TODO/WordWrap.md).
            const row = this.viewLineForPosition(sel.active.line, sel.active.character);
            const rowStart = this.viewLineRange(row).start;
            if (rowStart > 0) {
                const idealCol = this.viewLineStartColumn(row);
                return this.buildSelection(sel, sel.active.line, rowStart, idealCol, inSelectionMode);
            }
            const firstNonWs = firstNonWhitespaceIndex(content);
            const target = sel.active.character === firstNonWs && firstNonWs !== 0 ? 0 : firstNonWs;
            const idealCol = this.displayLineFor(content).offsetToColumn(target);
            return this.buildSelection(sel, sel.active.line, target, idealCol, inSelectionMode);
        });
        this.ensureCursorVisible();
    }

    /** Upstream `cursorLineStart` (Mac Ctrl+A): unlike {@link cursorHome}, doesn't stop at the indentation. */
    public cursorLineStart(inSelectionMode = false): void {
        this.selections = this.selections.map((sel) => {
            const row = this.viewLineForPosition(sel.active.line, sel.active.character);
            const rowStart = this.viewLineRange(row).start;
            return this.buildSelection(sel, sel.active.line, rowStart, this.viewLineStartColumn(row), inSelectionMode);
        });
        this.ensureCursorVisible();
    }

    /** idealColumn = MAX_SAFE_INTEGER makes Up/Down stick to the right edge. */
    public cursorEnd(inSelectionMode = false): void {
        this.selections = this.selections.map((sel) => {
            const row = this.viewLineForPosition(sel.active.line, sel.active.character);
            const target = this.lastOffsetInRow(sel.active.line, row);
            return this.buildSelection(sel, sel.active.line, target, Number.MAX_SAFE_INTEGER, inSelectionMode);
        });
        this.ensureCursorVisible();
    }

    /**
     * The end of the line on its last row; on a non-last fragment its last grapheme: the boundary offset belongs to
     * the next row (no cursor affinity, docs/TODO/WordWrap.md).
     */
    private lastOffsetInRow(line: number, row: number): number {
        const rowEnd = this.viewLineRange(row).end;
        if (rowEnd === this.document.getLineLength(line)) return rowEnd;
        const dl = this.displayLineFor(this.document.getLineContent(line));
        return dl.columnToOffset(dl.offsetToColumn(rowEnd) - 1);
    }

    public cursorWordLeft(inSelectionMode = false): void {
        this.selections = this.selections.map((sel) => {
            const pos = sel.active;
            if (pos.character === 0) {
                const prevLine = this.previousVisibleLine(pos.line);
                if (prevLine >= 0) {
                    const lineLen = this.document.getLineLength(prevLine);
                    const dl = this.displayLineFor(this.document.getLineContent(prevLine));
                    return this.buildSelection(sel, prevLine, lineLen, dl.offsetToColumn(lineLen), inSelectionMode);
                }
                return sel;
            }
            const line = this.document.getLineContent(pos.line);
            const newChar = findWordBoundaryLeft(this.wordClassifier, line, pos.character);
            const dl = this.displayLineFor(line);
            return this.buildSelection(sel, pos.line, newChar, dl.offsetToColumn(newChar), inSelectionMode);
        });
        this.ensureCursorVisible();
    }

    public cursorWordRight(inSelectionMode = false): void {
        this.selections = this.selections.map((sel) => {
            const pos = sel.active;
            const lineLen = this.document.getLineLength(pos.line);
            if (pos.character >= lineLen) {
                const nextLine = this.nextVisibleLine(pos.line);
                if (nextLine >= 0) {
                    return this.buildSelection(sel, nextLine, 0, 0, inSelectionMode);
                }
                return sel;
            }
            const line = this.document.getLineContent(pos.line);
            const newChar = findWordBoundaryRight(this.wordClassifier, line, pos.character);
            const dl = this.displayLineFor(line);
            return this.buildSelection(sel, pos.line, newChar, dl.offsetToColumn(newChar), inSelectionMode);
        });
        this.ensureCursorVisible();
    }

    public selectAll(): void {
        const lastLine = this.document.lineCount - 1;
        const lastChar = this.document.getLineLength(lastLine);
        this.selections = [createSelection(0, 0, lastLine, lastChar)];
    }

    public insertCursorAbove(): void {
        this.insertCursorVertically(-1);
    }

    public insertCursorBelow(): void {
        this.insertCursorVertically(1);
    }

    /** The primary (topmost) one survives: the terminal's hardware cursor follows it. */
    public removeSecondaryCursors(): void {
        // An idle assignment would wake the status bar, history and extension host for nothing.
        if (this.selections.length <= 1) return;
        this.selections = [this.selections[0]];
        this.ensureCursorVisible();
    }

    /** Never removes the last cursor: an editor always has one. */
    public toggleCursorAt(line: number, character: number): void {
        const position = createPosition(line, character);
        const covering = this.selections.findIndex((sel) => rangeContainsPosition(selectionToRange(sel), position));
        if (covering >= 0) {
            if (this.selections.length === 1) return;
            this.selections = this.selections.filter((_, i) => i !== covering);
            return;
        }
        const added = createCursorSelection(line, character);
        this.selections = [...this.selections, added];
        this.revealSelection(added);
    }

    /**
     * Repeated presses grow the stack for free: copies of inner cursors collapse via the
     * setter's merge, just as upstream `addCursorUp` relies on `normalize()`.
     */
    private insertCursorVertically(direction: 1 | -1): void {
        const added: ISelection[] = [];
        for (const sel of this.selections) {
            const translated = this.translateSelectionToAdjacentLine(sel, direction);
            if (translated !== null) added.push(translated);
        }
        if (added.length === 0) return;

        this.selections = [...this.selections, ...added];
        this.revealSelection(direction === -1 ? this.selections[0] : this.selections[this.selections.length - 1]);
    }

    /** `anchor` moves by its own display column, not `idealColumn`: otherwise tabs would skew the selection. */
    private translateSelectionToAdjacentLine(selection: ISelection, direction: 1 | -1): ISelection | null {
        const idealColumn = this.idealColumnOf(selection);
        const activeStep = this.stepPositionVertically(selection.active, idealColumn, direction);
        if (activeStep === null) return null;

        if (isSelectionCollapsed(selection)) {
            return createCursorSelection(activeStep.line, activeStep.character, activeStep.idealColumn);
        }

        const anchorContent = this.document.getLineContent(selection.anchor.line);
        const anchorColumn = this.displayLineFor(anchorContent).offsetToColumn(selection.anchor.character);
        const anchorStep = this.stepPositionVertically(selection.anchor, anchorColumn, direction);
        // The anchor hit the edge but active didn't: the copy would land inside the original
        // selection, the merge would eat it, and the cursor change event would fire idle.
        if (anchorStep === null) return null;

        return createSelection(
            anchorStep.line,
            anchorStep.character,
            activeStep.line,
            activeStep.character,
            activeStep.idealColumn,
        );
    }

    /** Without `idealColumn`, the column accounts for tabs and wide chars, unlike the per-char fallback of `getIdealColumn`. */
    private idealColumnOf(selection: ISelection): number {
        if (selection.idealColumn !== undefined) return selection.idealColumn;
        const content = this.document.getLineContent(selection.active.line);
        return this.displayLineFor(content).offsetToColumn(selection.active.character);
    }

    public cursorPageDown(inSelectionMode = false): void {
        this.cursorPage(1, inSelectionMode);
    }

    public cursorPageUp(inSelectionMode = false): void {
        this.cursorPage(-1, inSelectionMode);
    }

    /** A page is measured in VIEW lines: view zones take screen space too, stepping by document lines would overshoot. */
    private cursorPage(direction: 1 | -1, inSelectionMode: boolean): void {
        const pageSize = this.pageSize;
        this.selections = this.selections.map((sel) => {
            const pos = sel.active;
            const idealAbs = this.idealColumnOf(sel);
            const currentView = this.viewLineForPosition(pos.line, pos.character);
            /* v8 ignore start -- defensive: reconcileHiddenCursors fixes a hidden cursor before commands run */
            if (currentView < 0) return sel;
            /* v8 ignore stop */
            const targetView = Math.min(Math.max(0, currentView + direction * pageSize), this.getViewLineCount() - 1);
            // A view zone row maps to the nearest document row, as in docLineForViewLine: above first, then below.
            const targetRow = this.nearestDocRow(this.buildProjection(), targetView);
            const idealInRow = Math.max(0, idealAbs - this.viewLineStartColumn(currentView));
            const landing = this.landOnRow(targetRow, idealInRow);
            return this.buildSelection(sel, landing.line, landing.character, landing.idealColumn, inSelectionMode);
        });
        this.ensureCursorVisible();
    }

    /**
     * Upstream `cursorMove` (`CursorMoveCommands.simpleMove` / `viewportMove`). Every cursor moves, except for
     * `viewPortTop`/`Center`/`Bottom`, which leave only the primary one, as upstream. A cursor that lands in a
     * collapsed fold unfolds it, as upstream's folding controller does.
     */
    public cursorMove(args: ICursorMoveArgs): void {
        const { to, select } = args;
        if (to === "viewPortTop" || to === "viewPortCenter" || to === "viewPortBottom") {
            const line = this.viewportLine(to, args.value);
            const position = createPosition(line, firstNonBlankOrZero(this.document.getLineContent(line)));
            this.selections = [this.moveToPosition(this.selections[0], position, select)];
        } else {
            this.selections = this.selections.map((sel) => this.cursorMoveOne(sel, args));
        }
        for (const sel of this.selections) this.ensureLineVisible(sel.active.line);
        this.ensureCursorVisible();
    }

    private cursorMoveOne(sel: ISelection, { to, by, value, select }: ICursorMoveArgs): ISelection {
        const pos = sel.active;
        switch (to) {
            case "left":
            case "right": {
                const row = this.viewLineRange(this.viewLineForPosition(pos.line, pos.character));
                // Upstream `halfLine` is half the view line, whatever the value.
                const count = by === "halfLine" ? Math.round((row.end - row.start) / 2) : value;
                return this.moveToPosition(sel, this.characterAway(pos, to === "left" ? -1 : 1, count, row), select);
            }
            case "up":
            case "down": {
                const direction = to === "up" ? -1 : 1;
                if (by === "wrappedLine") return this.moveByRows(sel, direction * value, select);
                // Upstream steps a negative number of folded lines nowhere.
                const line =
                    by === "foldedLine"
                        ? this.visibleLineAway(pos.line, direction, value)
                        : Math.min(this.document.lineCount - 1, Math.max(0, pos.line + direction * value));
                return this.moveToLine(sel, line, select);
            }
            case "prevBlankLine":
                return this.buildSelection(sel, this.blankLineAway(pos.line, -1), 0, 0, select);
            case "nextBlankLine":
                return this.buildSelection(sel, this.blankLineAway(pos.line, 1), 0, 0, select);
            case "viewPortIfOutside":
                return this.selectionInViewport(sel, select);
            default:
                return this.moveToPosition(sel, createPosition(pos.line, this.offsetInRow(pos, to)), select);
        }
    }

    /**
     * Upstream `MoveOperations.moveLeft`/`moveRight` by `count`: `count - 1` graphemes within the view line, then one
     * more step, which may cross to the neighbouring line.
     */
    private characterAway(
        pos: IPosition,
        direction: 1 | -1,
        count: number,
        row: { start: number; end: number },
    ): IPosition | null {
        const dl = this.displayLineFor(this.document.getLineContent(pos.line));
        const slot = dl.slotIndexAtOffset(pos.character);
        const index = (slot < 0 ? dl.slots.length : slot) + direction * (count - 1);
        const offset = index < dl.slots.length ? dl.slots[Math.max(0, index)].offset : row.end;
        const clipped = createPosition(pos.line, Math.min(row.end, Math.max(row.start, offset)));
        // At the document edge the extra step goes nowhere, the clipped position stays.
        return (direction === -1 ? this.leftOf(clipped) : this.rightOf(clipped)) ?? clipped;
    }

    /** `count` screen rows, as many {@link cursorDown}s; a negative count goes up. Stops at the view edge. */
    private moveByRows(sel: ISelection, count: number, inSelectionMode: boolean): ISelection {
        // Stryker disable next-line EqualityOperator: a count of 0 takes no step either way
        const direction = count < 0 ? -1 : 1;
        let position = sel.active;
        let idealColumn = this.idealColumnOf(sel);
        for (let i = 0; i < Math.abs(count); i++) {
            const step = this.stepPositionVertically(position, idealColumn, direction);
            if (step === null) break;
            position = createPosition(step.line, step.character);
            idealColumn = step.idealColumn;
        }
        return this.buildSelection(sel, position.line, position.character, idealColumn, inSelectionMode);
    }

    /** A document line at the sticky column, which it keeps; at the document edge a selection collapses, as upstream. */
    private moveToLine(sel: ISelection, line: number, inSelectionMode: boolean): ISelection {
        const idealColumn = this.idealColumnOf(sel);
        const character = this.displayLineFor(this.document.getLineContent(line)).columnToOffset(idealColumn);
        return this.buildSelection(sel, line, character, idealColumn, inSelectionMode);
    }

    /** Upstream `moveToPrevBlankLine`/`moveToNextBlankLine`: past the blank lines around, to the next one or the edge. */
    private blankLineAway(from: number, direction: 1 | -1): number {
        const edge = direction === 1 ? this.document.lineCount - 1 : 0;
        let line = from;
        while (line !== edge && isBlankLine(this.document.getLineContent(line))) line += direction;
        while (line !== edge && !isBlankLine(this.document.getLineContent(line))) line += direction;
        return line;
    }

    /** The `wrappedLine*` targets: a spot on the cursor's own screen row. */
    private offsetInRow(pos: IPosition, to: CursorMoveDirection): number {
        const viewLine = this.viewLineForPosition(pos.line, pos.character);
        const { start, end } = this.viewLineRange(viewLine);
        const content = this.document.getLineContent(pos.line);
        const last = this.lastOffsetInRow(pos.line, viewLine);
        const text = content.slice(start, end);
        switch (to) {
            case "wrappedLineStart":
                return start;
            case "wrappedLineEnd":
                return last;
            case "wrappedLineColumnCenter": {
                const dl = this.displayLineFor(content);
                return Math.min(last, dl.columnToOffset(dl.offsetToColumn(start + Math.round(text.length / 2))));
            }
            case "wrappedLineFirstNonWhitespaceCharacter":
                return start + firstNonBlankOrZero(text);
            default: {
                // Upstream: right after the last non-blank character, so a blank row goes to its start.
                return Math.min(last, start + text.replace(/[ \t]+$/, "").length);
            }
        }
    }

    /**
     * Upstream `viewportMove` over the whole lines of {@link cursorRows}: `top` and `bottom` count `value` lines from
     * that edge, leaving out the rows of the margins so that the move does not scroll; `center` is the middle line of
     * the whole viewport.
     */
    private viewportLine(to: "viewPortTop" | "viewPortCenter" | "viewPortBottom", value: number): number {
        const projection = this.buildProjection();
        const { first, last } = this.cursorRows(to === "viewPortCenter" ? 0 : this.cursorMargin);
        const startLine = projection.docLineOfRow(first);
        // A line that starts above the top row is not whole on screen: upstream counts from the next one.
        const top = projection.startOffsetOfRow(first) > 0 ? startLine + 1 : startLine;
        const bottom = projection.docLineOfRow(this.nearestDocRow(projection, last));
        const line =
            to === "viewPortTop"
                ? Math.min(bottom, top + value - 1)
                : to === "viewPortBottom"
                  ? Math.max(top, bottom - value + 1)
                  : Math.round((startLine + bottom) / 2);
        return Math.min(this.document.lineCount - 1, Math.max(0, line));
    }

    public deleteRight(): IUndoElement | undefined {
        if (this.readOnly) return undefined;
        const edits: ITextEdit[] = [];

        for (const sel of this.sortedSelections()) {
            const range = selectionToRange(sel);
            if (range.start.line === range.end.line && range.start.character === range.end.character) {
                const pos = sel.active;
                const lineLen = this.document.getLineLength(pos.line);
                if (pos.character < lineLen) {
                    const lineContent = this.document.getLineContent(pos.line);
                    const dl = this.displayLineFor(lineContent);
                    const slotIndex = dl.slotIndexAtOffset(pos.character);
                    let nextEnd: number;
                    /* v8 ignore start -- the else is unreachable: Segmenter slots contiguously cover the line, so every in-range offset maps to a slot */
                    if (slotIndex >= 0) {
                        const slot = dl.slots[slotIndex];
                        nextEnd = slot.offset + slot.length;
                    } else {
                        nextEnd = Math.min(pos.character + 1, lineLen);
                    }
                    /* v8 ignore stop */
                    edits.push(createTextEdit(createRange(pos.line, pos.character, pos.line, nextEnd), ""));
                } else if (pos.line < this.document.lineCount - 1) {
                    edits.push(createTextEdit(createRange(pos.line, lineLen, pos.line + 1, 0), ""));
                }
            } else {
                edits.push(createTextEdit(range, ""));
            }
        }

        if (edits.length > 0) {
            const beforeSelections = this.cloneSelections();
            const versionBefore = this.document.versionId;
            const { appliedVersion, inverseEdits } = this.applyDocumentEdits(edits);
            this.adjustFoldingRegionsForEdits(edits);
            this.selections = this.selectionsAfterEdits(inverseEdits);
            this.ensureCursorVisible();
            return {
                label: "deleteRight",
                versionBefore,
                versionAfter: appliedVersion,
                forwardEdits: edits,
                backwardEdits: inverseEdits,
                beforeSelections,
                afterSelections: this.cloneSelections(),
            };
        }

        return undefined;
    }

    public deleteWordLeft(): IUndoElement | undefined {
        return this.deleteLeftTo("deleteWordLeft", (line, character) =>
            findWordBoundaryLeft(this.wordClassifier, line, character),
        );
    }

    public deleteAllLeft(): IUndoElement | undefined {
        return this.deleteLeftTo("deleteAllLeft", () => 0);
    }

    private deleteLeftTo(
        label: string,
        boundary: (line: string, character: number) => number,
    ): IUndoElement | undefined {
        if (this.readOnly) return undefined;
        const edits: ITextEdit[] = [];

        for (const sel of this.sortedSelections()) {
            const range = selectionToRange(sel);
            if (range.start.line === range.end.line && range.start.character === range.end.character) {
                const pos = sel.active;
                if (pos.character > 0) {
                    const line = this.document.getLineContent(pos.line);
                    const start = boundary(line, pos.character);
                    edits.push(createTextEdit(createRange(pos.line, start, pos.line, pos.character), ""));
                } else if (pos.line > 0) {
                    const prevLineLen = this.document.getLineLength(pos.line - 1);
                    edits.push(createTextEdit(createRange(pos.line - 1, prevLineLen, pos.line, 0), ""));
                }
            } else {
                edits.push(createTextEdit(range, ""));
            }
        }

        const clipped = clipDeletionOverlaps(edits);
        if (clipped.length > 0) {
            const beforeSelections = this.cloneSelections();
            const versionBefore = this.document.versionId;
            const { appliedVersion, inverseEdits } = this.applyDocumentEdits(clipped);
            this.adjustFoldingRegionsForEdits(clipped);
            this.selections = this.selectionsAfterEdits(inverseEdits);
            this.ensureCursorVisible();
            return {
                label,
                versionBefore,
                versionAfter: appliedVersion,
                forwardEdits: clipped,
                backwardEdits: inverseEdits,
                beforeSelections,
                afterSelections: this.cloneSelections(),
            };
        }

        return undefined;
    }

    public deleteWordRight(): IUndoElement | undefined {
        if (this.readOnly) return undefined;
        const edits: ITextEdit[] = [];

        for (const sel of this.sortedSelections()) {
            const range = selectionToRange(sel);
            if (range.start.line === range.end.line && range.start.character === range.end.character) {
                const pos = sel.active;
                const lineLen = this.document.getLineLength(pos.line);
                if (pos.character < lineLen) {
                    const line = this.document.getLineContent(pos.line);
                    const wordEnd = findWordBoundaryRight(this.wordClassifier, line, pos.character);
                    edits.push(createTextEdit(createRange(pos.line, pos.character, pos.line, wordEnd), ""));
                } else if (pos.line < this.document.lineCount - 1) {
                    edits.push(createTextEdit(createRange(pos.line, lineLen, pos.line + 1, 0), ""));
                }
            } else {
                edits.push(createTextEdit(range, ""));
            }
        }

        const clipped = clipDeletionOverlaps(edits);
        if (clipped.length > 0) {
            const beforeSelections = this.cloneSelections();
            const versionBefore = this.document.versionId;
            const { appliedVersion, inverseEdits } = this.applyDocumentEdits(clipped);
            this.adjustFoldingRegionsForEdits(clipped);
            this.selections = this.selectionsAfterEdits(inverseEdits);
            this.ensureCursorVisible();
            return {
                label: "deleteWordRight",
                versionBefore,
                versionAfter: appliedVersion,
                forwardEdits: clipped,
                backwardEdits: inverseEdits,
                beforeSelections,
                afterSelections: this.cloneSelections(),
            };
        }

        return undefined;
    }

    /** A single-line selection inserts up to the next tab stop ({@link indentUnitAt}), a multi-line one adds a level to each line. */
    public indentLines(): IUndoElement | undefined {
        const spansMultipleLines = this.selections.some((sel) => {
            const range = selectionToRange(sel);
            return range.start.line !== range.end.line;
        });
        if (!spansMultipleLines) {
            return this.typeEach((range) => this.indentUnitAt(range.start));
        }
        return this.shiftIndent(1);
    }

    /** Upstream `editor.action.indentLines`: a level on every touched line, wherever the caret stands. */
    public indentSelectedLines(): IUndoElement | undefined {
        return this.shiftIndent(1);
    }

    public outdentLines(): IUndoElement | undefined {
        return this.shiftIndent(-1);
    }

    /** Doesn't align to tab stops: upstream also adds exactly one level per line. */
    private indentUnit(): string {
        return this.insertSpaces ? " ".repeat(this.tabSize) : "\t";
    }

    /**
     * Up to the NEXT tab stop, as in upstream (`ab|` with tabSize 4 → column 4, not 6), by
     * visible column, not offset: a tab on the left or a wide grapheme shifts the tab stop.
     */
    private indentUnitAt(pos: IPosition): string {
        if (!this.insertSpaces) return "\t";
        const lineContent = this.document.getLineContent(pos.line);
        const visibleColumn = this.displayLineFor(lineContent).offsetToColumn(pos.character);
        return " ".repeat(this.tabSize - (visibleColumn % this.tabSize));
    }

    private shiftIndent(direction: 1 | -1): IUndoElement | undefined {
        if (this.readOnly) return undefined;
        const unit = this.indentUnit();
        const perLine = new Map<number, number>();
        const edits: ITextEdit[] = [];
        for (const line of this.collectTouchedLines()) {
            if (direction === 1) {
                edits.push(createTextEdit(createRange(line, 0, line, 0), unit));
                perLine.set(line, unit.length);
            } else {
                const removed = computeOutdentRemoval(this.document.getLineContent(line), this.tabSize);
                if (removed > 0) {
                    edits.push(createTextEdit(createRange(line, 0, line, removed), ""));
                    perLine.set(line, -removed);
                }
            }
        }

        if (edits.length === 0) return undefined;

        const beforeSelections = this.cloneSelections();
        const versionBefore = this.document.versionId;
        const { appliedVersion, inverseEdits } = this.applyDocumentEdits(edits);
        this.adjustFoldingRegionsForEdits(edits);
        this.selections = this.selections.map((sel) => this.remapSelectionForIndent(sel, perLine));
        this.ensureCursorVisible();
        return {
            label: direction === 1 ? "indent" : "outdent",
            versionBefore,
            versionAfter: appliedVersion,
            forwardEdits: edits,
            backwardEdits: inverseEdits,
            beforeSelections,
            afterSelections: this.cloneSelections(),
        };
    }

    /** A selection end at column 0 of the next line doesn't include that line, as in upstream. */
    private collectTouchedLines(): number[] {
        const lines = new Set<number>();
        for (const sel of this.selections) {
            const range = selectionToRange(sel);
            let endLine = range.end.line;
            if (endLine > range.start.line && range.end.character === 0) {
                endLine--;
            }
            for (let line = range.start.line; line <= endLine; line++) {
                lines.add(line);
            }
        }
        return [...lines].sort((a, b) => a - b);
    }

    /** On indent, an end at column 0 stays at 0; on outdent, a point inside the removed part goes to line start. */
    private remapSelectionForIndent(sel: ISelection, perLine: Map<number, number>): ISelection {
        const remap = (pos: IPosition): IPosition => {
            const delta = perLine.get(pos.line);
            if (delta === undefined) return pos;
            if (delta > 0) {
                return { line: pos.line, character: pos.character === 0 ? 0 : pos.character + delta };
            }
            return { line: pos.line, character: Math.max(0, pos.character + delta) };
        };
        const anchor = remap(sel.anchor);
        const active = remap(sel.active);
        return createSelection(anchor.line, anchor.character, active.line, active.character);
    }

    public copyLinesUp(): IUndoElement | undefined {
        return this.applyLineOperation("copyLinesUp", computeCopyLines(this.document, this.sortedSelections(), false));
    }

    public copyLinesDown(): IUndoElement | undefined {
        return this.applyLineOperation("copyLinesDown", computeCopyLines(this.document, this.sortedSelections(), true));
    }

    public duplicateSelection(): IUndoElement | undefined {
        return this.applyLineOperation(
            "duplicateSelection",
            computeDuplicateSelection(this.document, this.sortedSelections()),
        );
    }

    public moveLinesUp(): IUndoElement | undefined {
        return this.applyLineOperation("moveLinesUp", computeMoveLines(this.document, this.sortedSelections(), false));
    }

    public moveLinesDown(): IUndoElement | undefined {
        return this.applyLineOperation("moveLinesDown", computeMoveLines(this.document, this.sortedSelections(), true));
    }

    public deleteLines(): IUndoElement | undefined {
        return this.applyLineOperation("deleteLines", computeDeleteLines(this.document, this.sortedSelections()));
    }

    /** Clamps to the document: the pure functions keep the cursor column, but the line under it may have shrunk. */
    private applyLineOperation(label: string, computed: ILineOperationResult | null): IUndoElement | undefined {
        if (this.readOnly || computed === null) return undefined;
        const beforeSelections = this.cloneSelections();
        const versionBefore = this.document.versionId;
        const { appliedVersion, inverseEdits } = this.applyDocumentEdits(computed.edits);
        this.adjustFoldingRegionsForEdits(computed.edits);
        this.selections = computed.afterSelections.map((sel) => this.clampSelectionToDocument(sel));
        this.ensureCursorVisible();
        return {
            label,
            versionBefore,
            versionAfter: appliedVersion,
            forwardEdits: computed.edits,
            backwardEdits: inverseEdits,
            beforeSelections,
            afterSelections: this.cloneSelections(),
        };
    }

    /** Not just a guard: deleteLines puts the cursor on a line PAST the new document end, and the clamp brings it back. */
    private clampSelectionToDocument(sel: ISelection): ISelection {
        const clamp = (pos: IPosition): IPosition => {
            const line = Math.max(0, Math.min(pos.line, this.document.lineCount - 1));
            return { line, character: Math.max(0, Math.min(pos.character, this.document.getLineLength(line))) };
        };
        return { anchor: clamp(sel.anchor), active: clamp(sel.active), idealColumn: sel.idealColumn };
    }

    public getTextToCopy(emptySelectionClipboard: boolean): ITextToCopy {
        return computeTextToCopy(this.document, this.sortedSelections(), emptySelectionClipboard);
    }

    public cutSelections(emptySelectionClipboard: boolean): IUndoElement | undefined {
        if (this.readOnly) return undefined;
        const edits = computeCutEdits(this.document, this.sortedSelections(), emptySelectionClipboard);
        if (edits.length === 0) return undefined;
        const beforeSelections = this.cloneSelections();
        const versionBefore = this.document.versionId;
        const { appliedVersion, inverseEdits } = this.applyDocumentEdits(edits);
        this.adjustFoldingRegionsForEdits(edits);
        this.selections = this.selectionsAfterEdits(inverseEdits);
        this.ensureCursorVisible();
        return {
            label: "cut",
            versionBefore,
            versionAfter: appliedVersion,
            forwardEdits: edits,
            backwardEdits: inverseEdits,
            beforeSelections,
            afterSelections: this.cloneSelections(),
        };
    }

    /**
     * `pasteOnNewLine` is upstream's whole-line paste: a line copied from an EMPTY selection
     * goes in as a line above the cursor line; applies to each empty cursor separately.
     */
    public pasteText(text: string, pasteOnNewLine: boolean): IUndoElement | undefined {
        if (!isLinewisePaste(text, pasteOnNewLine)) return this.insertText(text);
        if (this.readOnly) return undefined;
        const beforeSelections = this.cloneSelections();
        const versionBefore = this.document.versionId;
        const sorted = this.sortedSelections();
        const edits = computePasteEdits(sorted.map(selectionToRange), text, pasteOnNewLine);
        const { appliedVersion, inverseEdits } = this.applyDocumentEdits(edits);
        this.adjustFoldingRegionsForEdits(edits);
        // A cursor at the end of the inserted text (start of the shifted line) goes back to its column.
        this.selections = this.selectionsAfterEdits(inverseEdits).map((after, i) =>
            isSelectionCollapsed(sorted[i])
                ? createCursorSelection(after.active.line, sorted[i].active.character)
                : after,
        );
        this.ensureCursorVisible();
        return {
            label: "paste",
            versionBefore,
            versionAfter: appliedVersion,
            forwardEdits: edits,
            backwardEdits: inverseEdits,
            beforeSelections,
            afterSelections: this.cloneSelections(),
        };
    }

    public ensureLineVisible(logicalLine: number): void {
        for (const region of this.foldedRegions) {
            if (region.isCollapsed && logicalLine > region.startLine && logicalLine <= region.endLine) {
                region.isCollapsed = false;
                this.bumpFoldsVersion();
            }
        }
    }

    public revealRange(range: IRange): void {
        this.ensureLineVisible(range.start.line);
        this.ensureLineVisible(range.end.line);
        this.revealPosition(range.start);
    }

    /**
     * Instead of upstream's `revealRangeInCenter`: a terminal picker covers the top and the middle of the
     * editor, up to row 17 of 24, so a live preview goes to the free rows below it, with some context under it.
     */
    public revealRangeNearBottom(range: IRange): void {
        this.revealRange(range);
        const visualLine = this.viewLineForPosition(range.start.line, range.start.character);
        const below = Math.min(REVEAL_NEAR_BOTTOM_CONTEXT, Math.floor((this.viewportHeight - 1) / 2));
        this.scrollTop = Math.max(0, visualLine - (this.viewportHeight - 1 - below));
    }

    /** The start lines of the collapsed regions, for {@link restoreCollapsedFolds}. */
    public getCollapsedFolds(): readonly number[] {
        return this.foldedRegions.filter((region) => region.isCollapsed).map((region) => region.startLine);
    }

    /** Puts back what a preview unfolded. Nothing changes, nothing is rebuilt: it runs on every arrow key. */
    public restoreCollapsedFolds(startLines: readonly number[]): void {
        const collapsed = new Set(startLines);
        let changed = false;
        for (const region of this.foldedRegions) {
            const isCollapsed = collapsed.has(region.startLine);
            if (region.isCollapsed === isCollapsed) continue;
            region.isCollapsed = isCollapsed;
            changed = true;
        }
        if (changed) this.bumpFoldsVersion();
    }

    /**
     * Upstream `_computeScrollTopToRevealRange`: only scrolls, so selections and folds stay and a line hidden
     * by a fold reveals its fold header. Upstream pads the box with `cursorSurroundingLines`, 0 by default;
     * ours defaults to 3 for the cursor (#89), which would keep `top` off the top row, so there is no padding.
     * The terminal has no scrollbar over the last row (upstream's extra line for `Simple`) and no scrolling
     * past the last line, so `top` and `center` stop at the end of the document.
     */
    public revealRangeByType(range: IRange, revealType: RangeRevealType): void {
        if (this.viewportWidth <= 0 || this.viewportHeight <= 0) return;
        this.revealRows(range, revealType);

        // Upstream `onRevealRangeRequest`: several lines scroll to the base, one reveals its columns, start first.
        if (range.start.line !== range.end.line) {
            this.scrollLeft = 0;
            return;
        }
        this.revealColumn(range.end);
        this.revealColumn(range.start);
    }

    /** Upstream `revealLine`: the whole line, rows only (`revealHorizontal` is false), the cursor stays. */
    public revealLineByType(line: number, revealType: RangeRevealType): void {
        if (this.viewportWidth <= 0 || this.viewportHeight <= 0) return;
        this.revealRows(createRange(line, 0, line, this.document.getLineLength(line)), revealType);
    }

    private revealRows(range: IRange, revealType: RangeRevealType): void {
        const boxStart = this.visibleRowOf(range.start);
        const boxEnd = this.visibleRowOf(range.end) + 1;
        this.scrollTop = Math.min(this.maxScrollTop, Math.max(0, this.scrollTopToReveal(boxStart, boxEnd, revealType)));
    }

    private scrollTopToReveal(boxStart: number, boxEnd: number, revealType: RangeRevealType): number {
        const height = this.viewportHeight;
        if (revealType === "top") return boxStart;
        if (revealType === "bottom") return Math.min(boxStart, boxEnd - height);
        const inViewport = this.scrollTop <= boxStart && boxEnd <= this.scrollTop + height;
        const centers = revealType === "center" || (revealType === "centerIfOutsideViewport" && !inViewport);
        const desired = centers
            ? Math.floor((boxStart + boxEnd - height) / 2)
            : Math.max(this.scrollTop, boxEnd - height);
        // Capped by the start: a box larger than the viewport shows its top, whatever the type.
        return Math.min(boxStart, desired);
    }

    /** The row of a position; a line hidden by a fold has none and answers with its fold header. */
    private visibleRowOf(position: IPosition): number {
        let line = position.line;
        while (this.logicalToVisualLine(line) < 0) line--;
        return this.viewLineForPosition(line, line === position.line ? position.character : 0);
    }

    /** For commands that add a selection: after normalization the new one may end up anywhere, not in `selections[0]`. */
    public revealSelection(selection: ISelection): void {
        const range = selectionToRange(selection);
        this.ensureLineVisible(range.start.line);
        this.ensureLineVisible(range.end.line);
        this.revealPosition(selection.active);
    }

    /** After a folding recompute that may have collapsed a region around the edited line. */
    public ensurePrimaryCursorVisible(): void {
        if (this.selections.length === 0) return;
        this.ensureLineVisible(this.selections[0].active.line);
        this.ensureCursorVisible();
    }

    public get lineCount(): number {
        return this.document.lineCount;
    }

    public get primaryCursorLine(): number {
        return this.selections[0]?.active.line ?? 0;
    }

    public get primaryCursorColumn(): number {
        return this.selections[0]?.active.character ?? 0;
    }

    public goToPosition(line: number, character = 0): void {
        const clampedLine = Math.max(0, Math.min(line, this.document.lineCount - 1));
        const clampedChar = Math.max(0, Math.min(character, this.document.getLineLength(clampedLine)));
        this.selections = [createCursorSelection(clampedLine, clampedChar)];
        this.ensureLineVisible(clampedLine);
        this.revealPosition(this.selections[0].active);
        // A line past the end may still arrive (the index of a document on disk): the jump is finished then.
        this.pendingTarget =
            line > clampedLine ? { line, character, parkedAt: createPosition(clampedLine, clampedChar) } : null;
        this.pendingTargetMovedAt = Date.now();
    }

    /**
     * Growth of a document on disk: a Go to Line or Ctrl+End that was clamped to the provisional end carries
     * on to its target (or the new provisional end). A cursor the user moved off the parked spot, more than
     * one cursor, or any other change of the document drop the target.
     */
    private continuePendingTarget(change: IDocumentContentChange): boolean {
        const target = this.pendingTarget;
        if (target === null) return false;
        this.pendingTarget = null;
        // An append to the file is follow's: the index is over, and the cursor rides it if it is on the end.
        if (change.isGrowth !== true || change.isAppend === true) return false;
        const [only] = this.selectionsValue;
        if (
            this.selectionsValue.length !== 1 ||
            !isSelectionCollapsed(only) ||
            !positionsEqual(only.active, target.parkedAt)
        ) {
            // Stryker disable next-line BooleanLiteral: with the target dropped the growth has nothing left to remap, every position is before the old end
            return false;
        }
        // Every chunk of the index is a growth (80 a second on a 6 GB log): moving the parked cursor with each
        // one sent a selection and a layout message to the extension host each time (QA 4.3). The cursor moves
        // at most once per interval, at once when its line is in, and on the growth that ends the index.
        const reached = target.line < this.document.lineCount;
        if (
            !reached &&
            change.isFinalGrowth !== true &&
            Date.now() - this.pendingTargetMovedAt < this.growthFollowIntervalMs
        ) {
            this.pendingTarget = target;
            // Stryker disable next-line BooleanLiteral: the remap of a growth on the last line leaves the parked cursor where it is anyway
            return true;
        }
        // Re-parks itself while the target is still past the end.
        this.goToPosition(target.line, target.character);
        return true;
    }

    public restoreSelections(selections: readonly ISelection[]): void {
        this.selections = [...selections];
        if (this.selections.length > 0) this.ensureLineVisible(this.selections[0].active.line);
        this.ensureCursorVisible();
    }

    private ensureCursorVisible(): void {
        if (this.selections.length === 0) return;
        this.revealPosition(this.selections[0].active);
    }

    private firstRowWithZonesAbove(row: number): number {
        const projection = this.buildProjection();
        let top = row;
        while (projection.zoneRowAt(top - 1) !== null) top--;
        return top;
    }

    private revealPosition(pos: IPosition): void {
        if (this.viewportWidth <= 0 || this.viewportHeight <= 0) return;

        // With wrap, use the position's ROW, not the first fragment: otherwise a long line's tail stays off screen.
        const visualLine = this.viewLineForPosition(pos.line, pos.character);
        /* v8 ignore start -- callers (goToPosition/revealRange/restoreSelections) expand folds before revealing, so a hidden line never reaches here */
        if (visualLine < 0) return;
        /* v8 ignore stop */

        const margin = this.cursorMargin;

        // The scrollTop range that shows the line with its margins. The zones right above the line belong to it: a code
        // lens stays visible over its line. A zone taller than the viewport gives way to the line itself.
        const lowest = visualLine - this.viewportHeight + 1 + margin;
        const highest = Math.max(this.firstRowWithZonesAbove(visualLine) - margin, lowest);
        // At either bound the assignment changes nothing.
        // Stryker disable next-line EqualityOperator: see above
        if (this.scrollTop > highest) {
            this.scrollTop = Math.max(0, highest);
        }
        // Not an else: Stryker does not see a disable comment in front of `else if`. After the branch above this is false.
        // Stryker disable next-line EqualityOperator: see above
        if (this.scrollTop < lowest) {
            this.scrollTop = lowest;
        }

        this.revealColumn(pos);
    }

    private revealColumn(pos: IPosition): void {
        // No wrap gate here: the scrollLeft setter holds "wrap ⇒ 0", so the writes below are no-ops.
        const insertions = this.lineInsertions;
        const dl = this.displayLineFor(
            composedLineContent(insertions, pos.line, this.document.getLineContent(pos.line)),
        );
        const col = dl.offsetToColumn(composedCaretOffset(insertions, pos.line, pos.character));
        // On a truncated line, reveal up to the last cell of the truncation badge, not a clipped badge at the edge.
        const revealCol = dl.isTruncated && col >= dl.displayWidth ? col + LONG_LINE_TRUNCATION_BADGE_WIDTH - 1 : col;
        if (col < this.scrollLeft) {
            this.scrollLeft = col;
        } else if (revealCol >= this.scrollLeft + this.viewportWidth) {
            this.scrollLeft = revealCol - this.viewportWidth + 1;
        }
    }

    private buildProjection(): IViewProjection {
        const wrapWidth = this.effectiveWrapWidth() ?? -1;
        const cache = this.projectionCache;
        if (
            // Stryker disable next-line ConditionalExpression: pure memoization, a rebuild gives the same rows
            cache !== null &&
            cache.docVersion === this.contentRevision &&
            cache.foldsVersion === this.foldsVersion &&
            cache.zonesVersion === this.zonesVersion &&
            cache.wrapInsertionsVersion === this.wrapInsertionsVersion &&
            cache.wrapWidth === wrapWidth &&
            cache.tabSize === this.tabSize
        ) {
            return cache.projection;
        }

        const hidden = collectHiddenRanges(this.foldedRegions);
        const pending = this.pendingProjectionChange;
        this.pendingProjectionChange = null;
        const lineCount = this.document.lineCount;
        const breaksCache = wrapWidth >= 0 ? this.wrapBreaks(wrapWidth) : null;
        const breaksFor = (line: number): readonly number[] | null => breaksCache?.getBreaks(line) ?? null;

        let projection: IViewProjection;
        // Stryker disable ConditionalExpression: the identity fast path and the replay are optimizations, the rows they give are the ones a rebuild gives
        if (hidden.length === 0 && wrapWidth < 0 && this.viewZonesValue.length === 0) {
            projection = new IdentityProjection(lineCount);
        } else if (cache !== null && this.canReplayInPlace(cache, hidden, pending, wrapWidth)) {
            if (pending !== null) cache.projection.applyLineChange(pending, hidden, breaksFor);
            projection = cache.projection;
        } else {
            projection = buildArrayProjection(lineCount, hidden, breaksFor, this.viewZonesValue);
        }
        // Stryker restore ConditionalExpression

        // Stryker disable next-line ObjectLiteral: pure memoization, an empty entry only means a rebuild on the next call
        this.projectionCache = {
            projection,
            docVersion: this.contentRevision,
            foldsVersion: this.foldsVersion,
            zonesVersion: this.zonesVersion,
            wrapInsertionsVersion: this.wrapInsertionsVersion,
            wrapWidth,
            tabSize: this.tabSize,
            hidden,
        };
        return projection;
    }

    /**
     * The cached rows can take the edit in place when the wrap inputs are the same, no zones are
     * involved on either side, and the collapsed folds after the edit are exactly the shifted
     * ones the rows were built with. A `false` is never wrong, only slower: the mutants that
     * widen it to a rebuild are equivalent.
     */
    private canReplayInPlace(
        cache: IProjectionCacheEntry,
        hidden: readonly IHiddenRange[],
        pending: IDocumentContentChange | null,
        wrapWidth: number,
    ): cache is IProjectionCacheEntry & { projection: ArrayProjection } {
        // Stryker disable next-line ConditionalExpression,BooleanLiteral,LogicalOperator: a false only costs a rebuild; an identity cache has no hidden ranges and fails the compare below anyway
        if (!(cache.projection instanceof ArrayProjection) || cache.projection.hasZones) return false;
        // Stryker disable next-line ConditionalExpression,EqualityOperator: see above, a rebuild gives the same rows
        if (this.viewZonesValue.length > 0 || cache.wrapWidth !== wrapWidth || cache.tabSize !== this.tabSize) {
            return false;
        }
        // Stryker disable next-line ConditionalExpression: see above, a rebuild gives the same rows
        if (cache.wrapInsertionsVersion !== this.wrapInsertionsVersion) return false;
        // Stryker disable next-line ConditionalExpression: see above
        if (pending === null) {
            // A version change without an event is a desync (as in LineBreaksCache): rebuild rather than guess.
            // Stryker disable next-line EqualityOperator,ConditionalExpression: the guard is unreachable in a synced document, every version change fires an event
            return cache.docVersion === this.contentRevision && hiddenRangesEqual(cache.hidden, hidden);
        }
        const expected = shiftHiddenRanges(cache.hidden, pending);
        // Stryker disable next-line ConditionalExpression: see above
        return expected !== null && hiddenRangesEqual(expected, hidden);
    }

    /** The closest visible line above, or -1; works for a hidden `logicalLine` too. */
    private previousVisibleLine(logicalLine: number): number {
        const projection = this.buildProjection();
        for (let line = logicalLine - 1; line >= 0; line--) {
            if (projection.firstRowOfDocLine(line) >= 0) return line;
        }
        return -1;
    }

    /** The closest visible line below, or -1; works for a hidden `logicalLine` too. */
    private nextVisibleLine(logicalLine: number): number {
        const projection = this.buildProjection();
        // Stryker disable next-line EqualityOperator: past the document firstRowOfDocLine is -1, the extra iteration returns nothing
        for (let line = logicalLine + 1; line < this.document.lineCount; line++) {
            // Stryker disable next-line EqualityOperator: a line after another one never starts at row 0
            if (projection.firstRowOfDocLine(line) >= 0) return line;
        }
        return -1;
    }

    /** Public: {@link UndoManager} applies edits bypassing {@link applyEdits} and must shift regions the same way. */
    public adjustFoldingRegionsForEdits(edits: readonly ITextEdit[]): void {
        const sorted = [...edits].sort((a, b) => comparePositions(b.range.start, a.range.start));

        for (const edit of sorted) {
            const editStartLine = edit.range.start.line;
            const editEndLine = edit.range.end.line;
            const insertedLineCount = edit.text.split("\n").length;
            const deletedLineCount = editEndLine - editStartLine;
            const lineDelta = insertedLineCount - 1 - deletedLineCount;
            this.adjustFoldingRegionsForLineChange(editStartLine, editEndLine, lineDelta);
        }
    }

    private adjustFoldingRegionsForLineChange(editStartLine: number, editEndLine: number, lineDelta: number): void {
        this.adjustViewZonesForLineChange(editStartLine, editEndLine, lineDelta);
        this.foldedRegions = this.foldedRegions.filter((region) => {
            if (editStartLine > region.endLine) {
                return true;
            }

            if (editEndLine < region.startLine) {
                region.startLine += lineDelta;
                region.endLine += lineDelta;
                return true;
            }

            if (editStartLine <= region.startLine && editEndLine >= region.startLine) {
                return false;
            }

            if (editStartLine > region.startLine && editEndLine <= region.endLine) {
                region.endLine += lineDelta;
                // Stryker disable next-line ConditionalExpression,EqualityOperator: always true, the edit starts past startLine and removes at most endLine - startLine - 1 lines; a safeguard
                return region.endLine > region.startLine;
            }

            /* v8 ignore start -- the fall-through else and the final `return true` are unreachable: reaching here needs editStartLine>endLine, but that case already returned at the "completely after" check */
            if (editStartLine > region.startLine && editStartLine <= region.endLine && editEndLine > region.endLine) {
                return false;
            }

            return true;
            /* v8 ignore stop */
        });
    }

    /**
     * View zones survive edits until the owner recomputes them. Cache and event are left alone:
     * the edit already bumps versionId and notifies render itself.
     */
    private adjustViewZonesForLineChange(editStartLine: number, editEndLine: number, lineDelta: number): void {
        if (this.viewZonesValue.length === 0 || lineDelta === 0) return;
        for (const [owner, zones] of this.viewZoneSets) {
            this.viewZoneSets.set(
                owner,
                zones.map((zone) => {
                    if (zone.afterLine > editEndLine) {
                        return { afterLine: zone.afterLine + lineDelta, size: zone.size };
                    }
                    if (zone.afterLine < editStartLine) return zone;
                    const clamped = Math.max(editStartLine - 1, Math.min(zone.afterLine, editEndLine + lineDelta));
                    return clamped === zone.afterLine ? zone : { afterLine: clamped, size: zone.size };
                }),
            );
        }
        this.viewZonesValue = this.mergedViewZones();
    }

    private sortedSelections(): ISelection[] {
        return [...this.selections].sort((a, b) => {
            const rangeA = selectionToRange(a);
            const rangeB = selectionToRange(b);
            return comparePositions(rangeA.start, rangeB.start);
        });
    }

    private buildEditsFromSelections(textFor: (range: IRange) => string): ITextEdit[] {
        return this.sortedSelections().map((sel) => {
            const range = selectionToRange(sel);
            return createTextEdit(range, textFor(range));
        });
    }

    /**
     * Positions come from the INVERSE edits: their range, in applied-document coordinates, exactly
     * covers the inserted text, and its end is the cursor. Document order; callers zip by index
     * with `sortedSelections()`. Arithmetic on the original coordinates pushed cursors past the
     * line end on multi-line batches and crashed render.
     */
    private selectionsAfterEdits(inverseEdits: readonly ITextEdit[]): ISelection[] {
        return inverseEdits.map((inverse) =>
            createCursorSelection(inverse.range.end.line, inverse.range.end.character),
        );
    }

    private buildSelection(
        original: ISelection,
        newLine: number,
        newChar: number,
        idealColumn: number,
        inSelectionMode: boolean,
    ): ISelection {
        if (inSelectionMode) {
            return createSelection(original.anchor.line, original.anchor.character, newLine, newChar, idealColumn);
        }
        return createCursorSelection(newLine, newChar, idealColumn);
    }

    public cloneSelections(): ISelection[] {
        return this.selections.map((s) => ({ ...s, anchor: { ...s.anchor }, active: { ...s.active } }));
    }
}

/** One leading tab or up to `tabSize` spaces. */
function computeOutdentRemoval(content: string, tabSize: number): number {
    if (content.length === 0) return 0;
    if (content.startsWith("\t")) return 1;
    let count = 0;
    while (count < tabSize && content[count] === " ") {
        count++;
    }
    return count;
}

/** Upstream `getLineFirstNonWhitespaceColumn`: spaces and tabs only. */
function isBlankLine(content: string): boolean {
    return /^[ \t]*$/.test(content);
}

/** The first character that is not a space or a tab; 0 on a blank line, as upstream's column 0 clamps to the start. */
function firstNonBlankOrZero(content: string): number {
    const match = /[^ \t]/.exec(content);
    return match === null ? 0 : match.index;
}

function firstNonWhitespaceIndex(content: string): number {
    for (let i = 0; i < content.length; i++) {
        if (!/\s/.test(content[i])) return i;
    }
    return content.length;
}

/**
 * A batch of deleting edits in document order: each start is raised to the previous end, a fully
 * covered edit is dropped. The document's `applyEdits` can't handle overlaps (two cursors in one
 * word): it ate "hello wo" instead of "hello" and produced negative columns. Merging is upstream behavior.
 */
function clipDeletionOverlaps(edits: readonly ITextEdit[]): ITextEdit[] {
    const clipped: ITextEdit[] = [];
    let previousEnd: IPosition | null = null;
    for (const edit of edits) {
        const limit = previousEnd ?? edit.range.start;
        // Stryker disable next-line EqualityOperator: on equality both branches give the same position (`limit` is `edit.range.start`), the `<` → `<=` mutant is equivalent
        const start = comparePositions(edit.range.start, limit) < 0 ? limit : edit.range.start;
        if (comparePositions(start, edit.range.end) >= 0) continue;
        clipped.push(
            createTextEdit(
                createRange(start.line, start.character, edit.range.end.line, edit.range.end.character),
                edit.text,
            ),
        );
        previousEnd = edit.range.end;
    }
    return clipped;
}

/** Like upstream Ctrl+Left: whitespace, then chars of one class. */
function findWordBoundaryLeft(classifier: WordCharacterClassifier, line: string, offset: number): number {
    let pos = offset;
    // No bounds check: past the line edge `charCodeAt` is NaN, which the classifier calls Regular.
    while (classifier.get(line.charCodeAt(pos - 1)) === WordCharacterClass.Whitespace) {
        pos--;
    }
    if (pos === 0) return 0;
    const cls = classifier.get(line.charCodeAt(pos - 1));
    while (pos > 0 && classifier.get(line.charCodeAt(pos - 1)) === cls) {
        pos--;
    }
    return pos;
}

/** Like upstream Ctrl+Right: chars of one class, then whitespace. */
function findWordBoundaryRight(classifier: WordCharacterClassifier, line: string, offset: number): number {
    let pos = offset;
    const len = line.length;
    /* v8 ignore start -- unreachable via callers: both cursorWordRight and deleteWordRight only call this when offset < line length */
    if (pos >= len) return len;
    /* v8 ignore stop */
    const cls = classifier.get(line.charCodeAt(pos));
    while (pos < len && classifier.get(line.charCodeAt(pos)) === cls) {
        pos++;
    }
    // No bounds check: past the line edge `charCodeAt` is NaN, which the classifier calls Regular.
    while (classifier.get(line.charCodeAt(pos)) === WordCharacterClass.Whitespace) {
        pos++;
    }
    return pos;
}
