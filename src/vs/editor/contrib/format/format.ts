import type { ICancellationToken } from "../../../base/common/cancellation.ts";
import { extensionKey } from "../../../platform/extensions/common/extensionDependencies.ts";
import { comparePositions } from "../../common/core/iPosition.ts";
import { createRange, type IRange } from "../../common/core/iRange.ts";
import type { ITextEdit } from "../../common/core/iTextEdit.ts";
import type { ILanguageFeatureTarget } from "../../common/languageFeatureRegistry.ts";
import type { IFormattingRequest } from "../../common/languages/iFormattingSource.ts";
import type { ILanguageFeaturesService } from "../../common/services/languageFeatures.ts";

// Upstream `editor/contrib/format/browser/format.ts`: range providers act as "synthetic"
// document formatters over the full range. `editor.defaultFormatter` picks by extension, as upstream's
// `DefaultFormatter`: a configured formatter that cannot serve the request means no formatter, never another one.
// Deviation: with nothing configured the first provider formats, upstream asks; there is no picker.
//
// Results are three-valued: `null` means no formatter, an empty array means nothing to change
// (or the provider failed — a silent no-op), otherwise edits.

export function hasDocumentFormatter(
    languageFeatures: ILanguageFeaturesService,
    target: ILanguageFeatureTarget,
): boolean {
    return (
        languageFeatures.documentFormattingEditProvider.has(target) ||
        languageFeatures.documentRangeFormattingEditProvider.has(target)
    );
}

function selectFormatter<T extends { readonly extensionId?: string }>(
    ordered: readonly T[],
    defaultFormatterId: string | null | undefined,
): T | undefined {
    if (!defaultFormatterId) return ordered.at(0);
    const wanted = extensionKey(defaultFormatterId);
    return ordered.find(({ extensionId }) => extensionId !== undefined && extensionKey(extensionId) === wanted);
}

/** `range` is the whole document ({@link documentRange}): a range formatter's request carries no text. */
export async function formatDocument(
    languageFeatures: ILanguageFeaturesService,
    target: ILanguageFeatureTarget,
    request: IFormattingRequest,
    range: IRange,
    token: ICancellationToken,
    defaultFormatterId?: string | null,
): Promise<readonly ITextEdit[] | null> {
    const real = selectFormatter(languageFeatures.documentFormattingEditProvider.ordered(target), defaultFormatterId);
    if (real !== undefined) return real.provideDocumentFormattingEdits(request, token).catch(() => []);
    const synthetic = selectFormatter(
        languageFeatures.documentRangeFormattingEditProvider.ordered(target),
        defaultFormatterId,
    );
    if (synthetic === undefined) return null;
    return synthetic.provideDocumentRangeFormattingEdits({ ...request, range }, token).catch(() => []);
}

/**
 * Upstream `formatDocumentRangesWithProvider` (Format Selection over every selection): the ranges are sorted and
 * overlapping or touching ones merged; a provider with `provideDocumentRangesFormattingEdits` gets them in one call,
 * otherwise each range is its own call, and two ranges whose edits intersect merge into one that is formatted anew.
 * Deviation: no `computeMoreMinimalEdits` pass — the edits go as the provider returned them, as for one range.
 */
export async function formatRanges(
    languageFeatures: ILanguageFeaturesService,
    target: ILanguageFeatureTarget,
    request: IFormattingRequest,
    ranges: readonly IRange[],
    token: ICancellationToken,
    defaultFormatterId?: string | null,
): Promise<readonly ITextEdit[] | null> {
    const provider = selectFormatter(
        languageFeatures.documentRangeFormattingEditProvider.ordered(target),
        defaultFormatterId,
    );
    if (provider === undefined) return null;
    const merged = mergeRanges(ranges);
    if (provider.provideDocumentRangesFormattingEdits !== undefined) {
        return provider.provideDocumentRangesFormattingEdits({ ...request, ranges: merged }, token).catch(() => []);
    }
    const compute = (range: IRange): Promise<readonly ITextEdit[]> =>
        provider.provideDocumentRangeFormattingEdits({ ...request, range }, token).catch(() => []);
    const editsList: (readonly ITextEdit[])[] = [];
    for (const range of merged) {
        if (token.isCancellationRequested) return [];
        editsList.push(await compute(range));
    }
    // The scan restarts after each merge, as upstream: the merged range may now clash with an earlier one.
    // Each merge leaves one range fewer, so there are at most `length - 1` merges: the count caps the loop.
    // Stryker disable next-line ConditionalExpression,EqualityOperator,UpdateOperator: a range never clashes with itself, so the scan stops after n - 1 merges either way
    for (let left = merged.length; left > 1; left--) {
        const clash = findClash(editsList);
        if (clash === undefined) break;
        if (token.isCancellationRequested) return [];
        const [i, j] = clash;
        const range = unionRange(merged[i], merged[j]);
        const edits = await compute(range);
        merged.splice(j, 1);
        merged.splice(i, 1);
        merged.push(range);
        editsList.splice(j, 1);
        editsList.splice(i, 1);
        editsList.push(edits);
    }
    return editsList.flat();
}

/** The first pair `i < j`, in upstream's scan order, of ranges whose edits intersect. */
function findClash(editsList: readonly (readonly ITextEdit[])[]): readonly [number, number] | undefined {
    for (const [i, edits] of editsList.entries()) {
        const j = editsList.findIndex((other, k) => k > i && editsIntersect(edits, other));
        if (j !== -1) return [i, j];
    }
    return undefined;
}

function unionRange(a: IRange, b: IRange): IRange {
    return {
        // Stryker disable next-line EqualityOperator: equal positions are interchangeable, either one is the start
        start: comparePositions(a.start, b.start) <= 0 ? a.start : b.start,
        // Stryker disable next-line EqualityOperator: equal positions are interchangeable, either one is the end
        end: comparePositions(a.end, b.end) >= 0 ? a.end : b.end,
    };
}

/** Upstream `Range.intersectRanges` is non-null for touching ranges too: they count as intersecting. */
function rangesIntersect(a: IRange, b: IRange): boolean {
    return comparePositions(a.start, b.end) <= 0 && comparePositions(b.start, a.end) <= 0;
}

function editsIntersect(a: readonly ITextEdit[], b: readonly ITextEdit[]): boolean {
    return a.some((x) => b.some((y) => rangesIntersect(x.range, y.range)));
}

/** Sorted by start; overlapping and touching ranges become one. */
function mergeRanges(ranges: readonly IRange[]): IRange[] {
    const merged: IRange[] = [];
    for (const range of [...ranges].sort((a, b) => comparePositions(a.start, b.start))) {
        const last = merged.at(-1);
        if (last !== undefined && rangesIntersect(last, range)) merged[merged.length - 1] = unionRange(last, range);
        else merged.push(range);
    }
    return merged;
}

/** `text` is LF-normalized. */
export function documentRange(text: string): IRange {
    const lines = text.split("\n");
    const lastLine = lines.length - 1;
    return createRange(0, 0, lastLine, lines[lastLine].length);
}
