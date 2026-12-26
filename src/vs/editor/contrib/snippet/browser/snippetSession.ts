import { groupAdjacentBy } from "../../../../base/common/arrays.ts";
import { assertReturnsDefined } from "../../../../base/common/assert.ts";
import { splitLines } from "../../../../base/common/strings.ts";
import { comparePositions, type IPosition, positionsEqual } from "../../../common/core/iPosition.ts";
import { type IRange, rangeContainsRange } from "../../../common/core/iRange.ts";
import { createSelection, type ISelection, selectionToRange } from "../../../common/core/iSelection.ts";
import { createTextEdit, type ITextEdit } from "../../../common/core/iTextEdit.ts";
import { countEOL } from "../../../common/core/misc/eolCounter.ts";
import { getLeadingWhitespace } from "../../../common/languages/autoIndent.ts";
import type { ITextDocument } from "../../../common/model/iTextDocument.ts";
import { TrackedRangeStickiness } from "../../../common/model/trackedDecorations.ts";

import { Choice, type Marker, Placeholder, SnippetParser, Text, TextmateSnippet, Variable } from "./snippetParser.ts";
import {
    ClipboardBasedVariableResolver,
    CommentBasedVariableResolver,
    CompositeSnippetVariableResolver,
    type ISnippetDocument,
    type ISnippetVariableSources,
    leadingWhitespaceBefore,
    ModelBasedVariableResolver,
    RandomBasedVariableResolver,
    SelectionBasedVariableResolver,
    TimeBasedVariableResolver,
    WorkspaceBasedVariableResolver,
} from "./snippetVariables.ts";

/**
 * Port of upstream `SnippetSession` for a list of edits (`createEditsAndSnippetsFromEdits`, as
 * `MainThreadTextEditor.insertSnippet` calls it): the text of every edit, then the tab stops of the inserted snippet.
 */

export interface ISnippetEdit {
    readonly range: IRange;
    readonly template: string;
    /**
     * What the selection variables (`TM_SELECTED_TEXT`, `TM_CURRENT_LINE`, …) read; `range` when absent. A completion
     * item's range only extends the caret's selection (upstream `overwriteBefore`/`overwriteAfter`).
     */
    readonly selection?: IRange;
    /** Upstream: this edit's own say over {@link ISnippetInsertOptions.adjustWhitespace} (a `SnippetTextEdit`). */
    readonly keepWhitespace?: boolean;
}

export interface ISnippetInsertOptions {
    /** `false` is `keepWhitespace`. */
    readonly adjustWhitespace: boolean;
    readonly tabSize: number;
    readonly insertSpaces: boolean;
    readonly variables?: ISnippetVariableSources;
}

export interface ISnippetInsert {
    /** In document order, against the text before the insert. */
    readonly edits: readonly ITextEdit[];
    /** The inserted text from the first edit's start, which the insert does not move; the gaps between the edits included. */
    readonly snippet: TextmateSnippet;
}

const EOL = "\n";

/** Upstream `normalizeIndentation` (`core/misc/indentation.ts`): the leading whitespace for the tab settings. */
function normalizeIndentation(
    line: string,
    { tabSize, insertSpaces }: Pick<ISnippetInsertOptions, "tabSize" | "insertSpaces">,
): string {
    const leading = getLeadingWhitespace(line);
    let columns = 0;
    for (const char of leading) columns += char === "\t" ? tabSize - (columns % tabSize) : 1;
    const indent = insertSpaces
        ? " ".repeat(columns)
        : "\t".repeat(Math.floor(columns / tabSize)) + " ".repeat(columns % tabSize);
    return indent + line.slice(leading.length);
}

/** Every line after the first gets `lineLeadingWhitespace`, normalized for the tab settings. */
function indentFollowingLines(
    lines: string[],
    lineLeadingWhitespace: string,
    options: Pick<ISnippetInsertOptions, "tabSize" | "insertSpaces">,
): void {
    for (let i = 1; i < lines.length; i++) {
        lines[i] = normalizeIndentation(lineLeadingWhitespace + lines[i], options);
    }
}

/**
 * Upstream `SnippetSession.adjustWhitespace` for a plain text (a completion item, which upstream inserts as an
 * escaped snippet): its first line is only normalized, every further one gets `lineLeadingWhitespace`.
 */
export function adjustTextWhitespace(
    text: string,
    lineLeadingWhitespace: string,
    options: Pick<ISnippetInsertOptions, "tabSize" | "insertSpaces">,
): string {
    const lines = splitLines(text);
    lines[0] = normalizeIndentation(lines[0], options);
    indentFollowingLines(lines, lineLeadingWhitespace, options);
    return lines.join(EOL);
}

/**
 * Upstream `SnippetSession.adjustWhitespace` over the markers of one edit (`fragment`; all when absent): the snippet
 * start is only normalized, every further line and a text that follows a line break get the leading whitespace of
 * the line at `position`.
 */
function adjustWhitespace(
    document: ISnippetDocument,
    position: IPosition,
    snippet: TextmateSnippet,
    options: ISnippetInsertOptions,
    fragment?: ReadonlySet<Marker>,
): void {
    const lineLeadingWhitespace = leadingWhitespaceBefore(document, position);
    let snippetText: string | undefined;
    snippet.walk((marker) => {
        if (!(marker instanceof Text) || marker.parent instanceof Choice || fragment?.has(marker) === false)
            return true;
        const lines = splitLines(marker.value);
        if (options.adjustWhitespace) {
            const offset = snippet.offset(marker);
            if (offset === 0) {
                lines[0] = normalizeIndentation(lines[0], options);
            } else {
                snippetText ??= snippet.toString();
                const previous = snippetText[offset - 1];
                if (previous === "\n" || previous === "\r") {
                    lines[0] = normalizeIndentation(lineLeadingWhitespace + lines[0], options);
                }
            }
            indentFollowingLines(lines, lineLeadingWhitespace, options);
        }
        marker.parent.replace(marker, [new Text(lines.join(EOL))]);
        snippetText = undefined;
        return true;
    });
}

/** The text a snippet inserted at `position` would have, its variables empty. */
export function snippetTextAt(
    document: ISnippetDocument,
    position: IPosition,
    template: string,
    options: Pick<ISnippetInsertOptions, "tabSize" | "insertSpaces">,
): string {
    const snippet = new SnippetParser().parse(template);
    const { tabSize, insertSpaces } = options;
    adjustWhitespace(document, position, snippet, { adjustWhitespace: true, tabSize, insertSpaces });
    return snippet.toString();
}

function positionAfter(start: IPosition, text: string): IPosition {
    const [lineBreaks, , lastLineLength] = countEOL(text);
    return lineBreaks === 0
        ? { line: start.line, character: start.character + lastLineLength }
        : { line: start.line + lineBreaks, character: lastLineLength };
}

/**
 * `snippetEdits` is not empty. One snippet over all edits, as upstream: the text between the edits goes in as text
 * markers, so a placeholder's offset in the snippet is its offset from the first edit's start in the new text, and a
 * tab stop that repeats in every edit is one group, selected in each.
 */
export function createSnippetInsert(
    document: ISnippetDocument,
    snippetEdits: readonly ISnippetEdit[],
    options: ISnippetInsertOptions,
): ISnippetInsert {
    const indexed = inDocumentOrder(snippetEdits);
    const parser = new SnippetParser();
    const snippet = new TextmateSnippet();
    const edits: ITextEdit[] = [];
    const resolverFor = variableResolvers(document, options.variables, indexed.length);
    let offset = 0;
    indexed.forEach(({ edit: { range, template, selection, keepWhitespace }, index }, i) => {
        if (i > 0) {
            const gap = new Text(document.getTextInRange({ start: indexed[i - 1].edit.range.end, end: range.start }));
            snippet.appendChild(gap);
            offset += gap.value.length;
        }
        // Upstream #206121: only this edit's variables, and the ones backfilled into earlier placeholders.
        const before = new Set<Marker>();
        snippet.walk((marker) => {
            before.add(marker);
            return true;
        });
        const fragment = parser.parseFragment(template, snippet);
        const adjust = keepWhitespace === undefined ? options.adjustWhitespace : !keepWhitespace;
        adjustWhitespace(document, range.start, snippet, { ...options, adjustWhitespace: adjust }, new Set(fragment));
        const resolver = resolverFor(snippet, selection ?? range, index);
        snippet.walk((marker) => {
            if (marker instanceof Variable && !before.has(marker)) marker.resolve(resolver);
            return true;
        });
        const text = snippet.toString();
        edits.push(createTextEdit(range, text.slice(offset)));
        offset = text.length;
    });
    // Upstream `createEditsAndSnippetsFromEdits`: a snippet with placeholders and no `$0` ends in one.
    parser.ensureFinalTabstop(snippet, false, true);
    return { edits, snippet };
}

function inDocumentOrder(snippetEdits: readonly ISnippetEdit[]): { edit: ISnippetEdit; index: number }[] {
    return snippetEdits
        .map((edit, index) => ({ edit, index }))
        .sort((a, b) => comparePositions(a.edit.range.start, b.edit.range.start));
}

/** The resolver of the edit at `index` of `count`; one resolver for all edits where the value does not depend on the edit. */
function variableResolvers(
    document: ISnippetDocument,
    variables: ISnippetVariableSources | undefined,
    count: number,
): (snippet: TextmateSnippet, selection: IRange, index: number) => CompositeSnippetVariableResolver {
    const { resource, clipboardText, comments, workspace } = variables ?? {};
    const modelBased = resource === undefined ? [] : [new ModelBasedVariableResolver(resource, workspace)];
    const commentBased = new CommentBasedVariableResolver(comments);
    const timeBased = new TimeBasedVariableResolver();
    const workspaceBased = new WorkspaceBasedVariableResolver(workspace);
    const randomBased = new RandomBasedVariableResolver();
    // Upstream's order.
    return (snippet, selection, index) =>
        new CompositeSnippetVariableResolver([
            ...modelBased,
            new ClipboardBasedVariableResolver(clipboardText, index, count),
            new SelectionBasedVariableResolver(document, snippet, selection, index),
            commentBased,
            timeBased,
            workspaceBased,
            randomBased,
        ]);
}

export interface INestedSnippetInsert {
    /** In document order, against the text before the insert. */
    readonly edits: readonly ITextEdit[];
    /** One per edit, as its text. */
    readonly snippets: readonly TextmateSnippet[];
}

/**
 * Upstream `createEditsAndSnippetsFromSelections` with `enforceFinalTabstop`, as `merge` calls it: a snippet of its
 * own per edit, ending in `$0` if it has none. `snippetEdits` is not empty.
 */
export function createNestedSnippetInsert(
    document: ISnippetDocument,
    snippetEdits: readonly ISnippetEdit[],
    options: ISnippetInsertOptions,
): INestedSnippetInsert {
    const indexed = inDocumentOrder(snippetEdits);
    const resolverFor = variableResolvers(document, options.variables, indexed.length);
    const snippets = indexed.map(({ edit: { range, template, selection }, index }) => {
        // Upstream enforces `$0` in plain text too; it is trivial either way.
        const snippet = new SnippetParser().parse(template, true);
        adjustWhitespace(document, range.start, snippet, options);
        return snippet.resolveVariables(resolverFor(snippet, selection ?? range, index));
    });
    return {
        edits: indexed.map(({ edit: { range } }, i) => createTextEdit(range, snippets[i].toString())),
        snippets,
    };
}

/** What a session reads and decorates of the document. */
export type ISnippetSessionDocument = Pick<
    ITextDocument,
    "deltaDecorations" | "getDecorationRange" | "changeDecorationOptions" | "getTextInRange"
>;

/** Upstream `OneSnippet.activeChoice`. */
export interface ISnippetActiveChoice {
    readonly choice: Choice;
    readonly range: IRange;
}

/** What {@link SnippetSession.placeholderTransformEdits} indents a multi-line result with. */
export interface ISnippetSessionIndentation {
    /** The leading whitespace of the line the snippet starts on. */
    readonly lineLeadingWhitespace: string;
    readonly tabSize: number;
    readonly insertSpaces: boolean;
}

const ACTIVE = {
    description: "snippet-placeholder-active",
    stickiness: TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges,
};
const INACTIVE = { description: "snippet-placeholder", stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges };

/** A snippet merged into a session's tab stop: its text is in the document from `start`. */
export interface INestedSnippet {
    readonly snippet: TextmateSnippet;
    readonly start: IPosition;
}

/**
 * Upstream's tab stop order after merges. Upstream rewrites the indexes and the tree of its snippet; here the trees
 * stay as parsed and the order lives beside them, so a merge is undone by putting the previous layout back.
 */
interface ISnippetLayout {
    /** By index, `$0` of the outermost snippet last; a nested snippet's groups where its tab stop was. */
    readonly groups: readonly (readonly Placeholder[])[];
    /** Upstream `enclosingPlaceholders` in the merged tree: through the snippets a placeholder is nested in. */
    readonly enclosing: ReadonlyMap<Placeholder, readonly Placeholder[]>;
}

interface ISnippetMerge {
    readonly key: number;
    readonly layout: ISnippetLayout;
    readonly groupIndex: number;
    /** The decorations of then. The replaced placeholders keep theirs: the one of a tab stop tracks the nested text. */
    readonly decorations: Map<Placeholder, string>;
    readonly added: readonly Placeholder[];
}

/** Upstream `groupBy(placeholders, Placeholder.compareByIndex)`: by index, `$0` last, the given order inside. */
function groupByIndex(placeholders: readonly Placeholder[]): Placeholder[][] {
    return [
        ...groupAdjacentBy(
            [...placeholders].sort((a, b) => Placeholder.compareByIndex(a, b)),
            (a, b) => a.index === b.index,
        ),
    ];
}

/** The placeholders inside `marker`, at any depth. */
function placeholdersWithin(marker: Marker): Placeholder[] {
    return marker.children.flatMap((child) =>
        child instanceof Placeholder ? [child, ...placeholdersWithin(child)] : placeholdersWithin(child),
    );
}

/**
 * Upstream `OneSnippet.isTrivialSnippet`: no placeholder, or only a final one at its very end — it goes in as text,
 * without a merge.
 */
export function isTrivialSnippet(snippet: TextmateSnippet): boolean {
    // In document order, the rightmost one is the last and only one; with others, a `$0` came after it.
    return snippet.placeholders.every((placeholder) => placeholder === snippet.rightMostDescendant);
}

/**
 * Port of upstream `OneSnippet` with the parts of `SnippetSession` it needs: an insert from edits is always one
 * snippet over all of them. A placeholder is a tracked decoration; the active group's placeholders (and the ones
 * enclosing them) grow when typing at their edges, the rest never do. Mirrors are no mechanism of their own: `move`
 * gives a selection per placeholder of the group, and the editor's carets type into each.
 */
export class SnippetSession {
    private layout: ISnippetLayout;
    private groupIndex = -1;
    private decorations = new Map<Placeholder, string>();
    /** The merges, the last one on top. */
    private readonly merges: ISnippetMerge[] = [];

    /** `snippet` is in the document from `start`, as {@link createSnippetInsert} built it. */
    public constructor(
        private readonly document: ISnippetSessionDocument,
        snippet: TextmateSnippet,
        start: IPosition,
        private readonly indentation: ISnippetSessionIndentation,
    ) {
        const { placeholders } = snippet;
        this.layout = {
            groups: groupByIndex(placeholders),
            enclosing: new Map(
                placeholders.map((placeholder) => [placeholder, snippet.enclosingPlaceholders(placeholder)]),
            ),
        };
        this.decorate({ snippet, start });
    }

    /** A decoration for every placeholder of `nested`. */
    private decorate({ snippet, start }: INestedSnippet): void {
        const text = snippet.toString();
        const at = (snippetOffset: number): IPosition => positionAfter(start, text.slice(0, snippetOffset));
        const { placeholders } = snippet;
        const ids = this.document.deltaDecorations(
            // Stryker disable next-line ArrayDeclaration: equivalent, an unknown id to remove is ignored
            [],
            placeholders.map((placeholder) => {
                const from = snippet.offset(placeholder);
                return {
                    range: { start: at(from), end: at(from + snippet.fullLen(placeholder)) },
                    options: INACTIVE,
                };
            }),
        );
        placeholders.forEach((placeholder, i) => this.decorations.set(placeholder, ids[i]));
    }

    public dispose(): void {
        this.document.deltaDecorations([...this.decorations.values()], []);
    }

    public get isAtFirstPlaceholder(): boolean {
        return this.groupIndex <= 0;
    }

    public get isAtLastPlaceholder(): boolean {
        return this.groupIndex === this.layout.groups.length - 1;
    }

    /** Upstream `activePlaceholderCount`: the placeholders of the current group. */
    public get activePlaceholderCount(): number {
        return this.layout.groups[this.groupIndex].length;
    }

    /**
     * Upstream `OneSnippet.move`, its first half: the edits that leave the current group, its placeholders with a
     * transform replaced by the transform of their text. Further lines of a result get the indentation of the
     * snippet's line. Only after the first {@link move}.
     */
    public placeholderTransformEdits(): ITextEdit[] {
        const edits: ITextEdit[] = [];
        for (const placeholder of this.layout.groups[this.groupIndex]) {
            const { transform } = placeholder;
            if (transform === undefined) continue;
            const range = this.rangeOf(placeholder);
            const lines = splitLines(transform.resolve(this.document.getTextInRange(range)));
            indentFollowingLines(lines, this.indentation.lineLeadingWhitespace, this.indentation);
            edits.push(createTextEdit(range, lines.join(EOL)));
        }
        return edits;
    }

    /**
     * Upstream `OneSnippet.activeChoice`: the choice of the current group's first placeholder, and where that
     * placeholder is now. Only after the first {@link move}.
     */
    public get activeChoice(): ISnippetActiveChoice | undefined {
        const [placeholder] = this.layout.groups[this.groupIndex];
        const { choice } = placeholder;
        return choice === undefined ? undefined : { choice, range: this.rangeOf(placeholder) };
    }

    /**
     * Upstream `OneSnippet.move`, its second half: to the next group or the previous one, or with `undefined` the
     * current one again; a group whose placeholders were all deleted by the user is skipped.
     */
    public move(fwd: boolean | undefined): ISelection[] {
        let couldSkipThisPlaceholder = false;
        if (fwd === true && !this.isAtLastPlaceholder) {
            this.groupIndex += 1;
            couldSkipThisPlaceholder = true;
        } else if (fwd === false && this.groupIndex > 0) {
            this.groupIndex -= 1;
            couldSkipThisPlaceholder = true;
        }
        const group = this.layout.groups[this.groupIndex];
        couldSkipThisPlaceholder &&= group.every((placeholder) => this.hasPlaceholderBeenCollapsed(placeholder));
        this.activateGroup();
        if (couldSkipThisPlaceholder) return this.move(fwd);
        return group.map((placeholder) => {
            const { start, end } = this.rangeOf(placeholder);
            return createSelection(start.line, start.character, end.line, end.character);
        });
    }

    /** The current group's placeholders and the ones enclosing them grow when typing at their edges. */
    private activateGroup(): void {
        const active = new Set<Placeholder>();
        for (const placeholder of this.layout.groups[this.groupIndex]) {
            // Upstream keeps the final tab stop from growing; the session ends on it, so that never shows.
            active.add(placeholder);
            for (const enclosing of this.enclosingOf(placeholder)) active.add(enclosing);
        }
        for (const [placeholder, id] of this.decorations) {
            this.document.changeDecorationOptions(id, active.has(placeholder) ? ACTIVE : INACTIVE);
        }
    }

    /**
     * Upstream `OneSnippet.merge`: `nested` — one per placeholder of the current group, in document order, each
     * inserted in its place — takes that group's place, every replaced placeholder gone with the ones inside it; a
     * nested `$0` is a tab stop back to the outer snippet. {@link undoMerge} with `key` puts the session back. Then
     * {@link move} with `undefined` selects the first nested group.
     */
    public merge(nested: readonly INestedSnippet[], key: number): void {
        const { layout, groupIndex } = this;
        const enclosing = new Map(layout.enclosing);
        const decorations = new Map(this.decorations);
        const replaced = new Set<Placeholder>();
        const added: Placeholder[] = [];
        layout.groups[groupIndex].forEach((placeholder, i) => {
            const { snippet } = nested[i];
            const outer = this.enclosingOf(placeholder);
            for (const inner of snippet.placeholders) {
                enclosing.set(inner, [...snippet.enclosingPlaceholders(inner), ...outer]);
                added.push(inner);
            }
            for (const gone of [placeholder, ...placeholdersWithin(placeholder)]) replaced.add(gone);
            this.decorate(nested[i]);
        });
        this.merges.push({ key, layout, groupIndex, decorations, added });
        // A group left empty is skipped by `move`, as one collapsed.
        const kept = (groups: readonly (readonly Placeholder[])[]): (readonly Placeholder[])[] =>
            groups.map((group) => group.filter((placeholder) => !replaced.has(placeholder)));
        const before = kept(layout.groups.slice(0, groupIndex));
        this.layout = {
            groups: [...before, ...groupByIndex(added), ...kept(layout.groups.slice(groupIndex + 1))],
            enclosing,
        };
        this.groupIndex = before.length;
    }

    /**
     * The last {@link merge}, if made with `key`, undone: its nested placeholders go, the replaced ones come back on
     * the group of then. `false`, with nothing changed, otherwise.
     */
    public undoMerge(key: number): boolean {
        const merge = this.merges.at(-1);
        if (merge?.key !== key) return false;
        this.merges.pop();
        this.document.deltaDecorations(
            merge.added.map((placeholder) => assertReturnsDefined(this.decorations.get(placeholder))),
            [],
        );
        this.decorations = merge.decorations;
        this.layout = merge.layout;
        this.groupIndex = merge.groupIndex;
        this.activateGroup();
        return true;
    }

    private enclosingOf(placeholder: Placeholder): readonly Placeholder[] {
        return assertReturnsDefined(this.layout.enclosing.get(placeholder));
    }

    /**
     * Upstream `_hasPlaceholderBeenCollapsed`: the placeholder, or one enclosing it, had text when authored and its
     * range is empty now.
     */
    private hasPlaceholderBeenCollapsed(placeholder: Placeholder): boolean {
        return [placeholder, ...this.enclosingOf(placeholder)].some((marker) => {
            const { start, end } = this.rangeOf(marker);
            return positionsEqual(start, end) && marker.toString().length > 0;
        });
    }

    /**
     * Upstream `SnippetSession.isSelectionWithinPlaceholders` for one snippet: some group other than `$0` has as many
     * placeholders as there are selections, each containing its selection. Both are in document order already: the
     * editor sorts its selections, and a group keeps the document order, which tracked ranges never change.
     */
    public isSelectionWithinPlaceholders(selections: readonly ISelection[]): boolean {
        return this.layout.groups
            .slice(0, -1)
            .some(
                (group) =>
                    group.length === selections.length &&
                    group.every((placeholder, i) =>
                        rangeContainsRange(this.rangeOf(placeholder), selectionToRange(selections[i])),
                    ),
            );
    }

    /**
     * Where the tab stops are now, `$0` left out, for the frame: a placeholder inside another one left out, so none
     * overlap. In document order, an enclosing placeholder before the ones it holds.
     */
    public tabstopRanges(): IRange[] {
        const ranges = this.layout.groups
            .slice(0, -1)
            .flat()
            .map((placeholder) => this.rangeOf(placeholder))
            .sort((a, b) => comparePositions(a.start, b.start) || comparePositions(b.end, a.end));
        const outer: IRange[] = [];
        for (const range of ranges) {
            const last = outer.at(-1);
            if (last === undefined || !rangeContainsRange(last, range)) outer.push(range);
        }
        return outer;
    }

    private rangeOf(placeholder: Placeholder): IRange {
        // Only this class removes its decorations.
        return assertReturnsDefined(
            this.document.getDecorationRange(assertReturnsDefined(this.decorations.get(placeholder))),
        );
    }
}
