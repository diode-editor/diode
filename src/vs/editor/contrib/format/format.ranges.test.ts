import { describe, expect, it, vi } from "vitest";

import { CancellationTokenSource } from "../../../base/common/cancellation.ts";
import { Uri } from "../../../base/common/uri.ts";
import { createRange, type IRange } from "../../common/core/iRange.ts";
import type { ITextEdit } from "../../common/core/iTextEdit.ts";
import type { IFormattingRequest } from "../../common/languages/iFormattingSource.ts";
import { LanguageFeaturesService } from "../../common/services/languageFeaturesService.ts";

import { formatRanges } from "./format.ts";

// Upstream `formatDocumentRangesWithProvider`: Format Selection over several selections.

const TS = { uri: Uri.file("/w/a.ts"), languageId: "typescript" };
const REQUEST: IFormattingRequest = {
    uri: TS.uri.toString(),
    languageId: "typescript",
    versionId: 1,
    tabSize: 4,
    insertSpaces: true,
};
const TOKEN = new CancellationTokenSource().token;
const line = (n: number, from = 0, to = 1): IRange => createRange(n, from, n, to);
const edit = (range: IRange, text = "x"): ITextEdit => ({ range, text });
const key = (range: IRange): string =>
    `${range.start.line}:${range.start.character}-${range.end.line}:${range.end.character}`;

type RangeRequest = IFormattingRequest & { readonly range: IRange };

/** A provider without the multi-range method; it answers each range from `answers` (by range), else nothing. */
function perRangeProvider(answers: Record<string, readonly ITextEdit[]> = {}) {
    const features = new LanguageFeaturesService();
    const provide = vi.fn((request: RangeRequest) => Promise.resolve(answers[key(request.range)] ?? []));
    features.documentRangeFormattingEditProvider.register("*", { provideDocumentRangeFormattingEdits: provide });
    const calls = (): string[] => provide.mock.calls.map(([request]) => key(request.range));
    return { features, provide, calls };
}

describe("formatRanges: a provider with provideDocumentRangesFormattingEdits", () => {
    function multiProvider(result: Promise<readonly ITextEdit[]>) {
        const features = new LanguageFeaturesService();
        const single = vi.fn(() => Promise.resolve([edit(line(9), "single")]));
        const multi = vi.fn((_request: IFormattingRequest, _token: unknown) => result);
        features.documentRangeFormattingEditProvider.register("*", {
            provideDocumentRangeFormattingEdits: single,
            provideDocumentRangesFormattingEdits: multi,
        });
        return { features, single, multi };
    }

    it("gets one call with the ranges sorted and overlapping, touching or contained ones merged", async () => {
        const { features, single, multi } = multiProvider(Promise.resolve([edit(line(0), "multi")]));
        const ranges = [
            createRange(3, 0, 3, 2),
            createRange(0, 4, 1, 2), // touches the next one at (0,4)
            createRange(0, 0, 0, 4),
            createRange(1, 0, 1, 1), // inside the merged (0,0)-(1,2)
            createRange(5, 0, 6, 0),
            createRange(5, 2, 5, 3), // inside (5,0)-(6,0): the end stays (6,0)
        ];
        expect(await formatRanges(features, TS, REQUEST, ranges, TOKEN)).toEqual([edit(line(0), "multi")]);
        expect(single).not.toHaveBeenCalled();
        expect(multi).toHaveBeenCalledTimes(1);
        expect(multi.mock.calls[0]).toStrictEqual([
            { ...REQUEST, ranges: [createRange(0, 0, 1, 2), createRange(3, 0, 3, 2), createRange(5, 0, 6, 0)] },
            TOKEN,
        ]);
    });

    it("also serves a single range, as an array of one", async () => {
        const { features, single, multi } = multiProvider(Promise.resolve([]));
        await formatRanges(features, TS, REQUEST, [line(2)], TOKEN);
        expect(single).not.toHaveBeenCalled();
        expect(multi.mock.calls[0]?.[0]).toStrictEqual({ ...REQUEST, ranges: [line(2)] });
    });

    it("a failure is an empty answer, not no formatter", async () => {
        const { features } = multiProvider(Promise.reject(new Error("boom")));
        expect(await formatRanges(features, TS, REQUEST, [line(0), line(2)], TOKEN)).toEqual([]);
    });
});

describe("formatRanges: a provider with only provideDocumentRangeFormattingEdits", () => {
    it("is asked once per range in document order; the edits of all ranges come back together", async () => {
        const { features, provide, calls } = perRangeProvider({
            "0:0-0:1": [edit(createRange(0, 0, 0, 2), "a")],
            // Ends right before the next edit starts at (0,3): no conflict.
            "2:0-2:1": [edit(createRange(0, 3, 0, 4), "b"), edit(line(2), "c")],
        });
        const result = await formatRanges(features, TS, REQUEST, [line(2), line(0)], TOKEN);
        expect(calls()).toEqual(["0:0-0:1", "2:0-2:1"]);
        expect(result).toEqual([
            edit(createRange(0, 0, 0, 2), "a"),
            edit(createRange(0, 3, 0, 4), "b"),
            edit(line(2), "c"),
        ]);
        expect(provide.mock.calls[0]).toStrictEqual([{ ...REQUEST, range: line(0) }, TOKEN]);
    });

    it("two ranges whose edits intersect or touch merge into one, formatted anew", async () => {
        const { features, calls } = perRangeProvider({
            "0:0-0:1": [edit(createRange(0, 0, 1, 0), "a")],
            "2:0-2:1": [edit(createRange(1, 0, 2, 1), "b")], // starts where the first edit ends
            "0:0-2:1": [edit(createRange(0, 0, 2, 1), "whole")],
        });
        expect(await formatRanges(features, TS, REQUEST, [line(0), line(2)], TOKEN)).toEqual([
            edit(createRange(0, 0, 2, 1), "whole"),
        ]);
        expect(calls()).toEqual(["0:0-0:1", "2:0-2:1", "0:0-2:1"]);
    });

    it("a clash is any one pair of edits touching, whichever range's edit comes first in the text", async () => {
        const { features, calls } = perRangeProvider({
            // The first range's edit lies AFTER the second range's edits; it starts where one of them ends.
            "0:0-0:1": [edit(createRange(1, 0, 2, 0), "a")],
            "2:0-2:1": [edit(createRange(0, 0, 0, 1), "far"), edit(createRange(0, 2, 1, 0), "b")],
            "0:0-2:1": [edit(createRange(0, 0, 2, 1), "whole")],
        });
        expect(await formatRanges(features, TS, REQUEST, [line(0), line(2)], TOKEN)).toEqual([
            edit(createRange(0, 0, 2, 1), "whole"),
        ]);
        expect(calls()).toEqual(["0:0-0:1", "2:0-2:1", "0:0-2:1"]);
    });

    it("a merged range is checked again against the others: the scan restarts", async () => {
        // The first and the third clash; their union then clashes with the second one in between.
        const { features, calls } = perRangeProvider({
            "0:0-0:1": [edit(line(4), "a")],
            "2:0-2:1": [edit(line(2), "b")],
            "4:0-4:1": [edit(line(4), "c")],
            "0:0-4:1": [edit(line(2), "ac")],
        });
        const result = await formatRanges(features, TS, REQUEST, [line(0), line(2), line(4)], TOKEN);
        // The union of (2,0)-(2,1) and the earlier-starting, later-ending (0,0)-(4,1) is (0,0)-(4,1) again.
        expect(calls()).toEqual(["0:0-0:1", "2:0-2:1", "4:0-4:1", "0:0-4:1", "0:0-4:1"]);
        expect(result).toEqual([edit(line(2), "ac")]);
    });

    it("an empty answer clashes with nothing", async () => {
        const { features, calls } = perRangeProvider({ "2:0-2:1": [edit(line(0), "b")] });
        expect(await formatRanges(features, TS, REQUEST, [line(0), line(2)], TOKEN)).toEqual([edit(line(0), "b")]);
        expect(calls()).toEqual(["0:0-0:1", "2:0-2:1"]);
    });

    it("a failing range contributes nothing; the others still format", async () => {
        const features = new LanguageFeaturesService();
        features.documentRangeFormattingEditProvider.register("*", {
            provideDocumentRangeFormattingEdits: ({ range }) =>
                range.start.line === 0 ? Promise.reject(new Error("boom")) : Promise.resolve([edit(line(2))]),
        });
        expect(await formatRanges(features, TS, REQUEST, [line(0), line(2)], TOKEN)).toEqual([edit(line(2))]);
    });

    it("cancellation stops asking: no further range and no recomputation, an empty result", async () => {
        const source = new CancellationTokenSource();
        const features = new LanguageFeaturesService();
        const provide = vi.fn((_request: RangeRequest) => {
            source.cancel();
            return Promise.resolve([edit(line(0))]);
        });
        features.documentRangeFormattingEditProvider.register("*", { provideDocumentRangeFormattingEdits: provide });
        expect(await formatRanges(features, TS, REQUEST, [line(0), line(2)], source.token)).toEqual([]);
        expect(provide).toHaveBeenCalledTimes(1);

        // Cancelled after the last range: the clash is not recomputed.
        const late = new CancellationTokenSource();
        const clash = perRangeProvider({ "0:0-0:1": [edit(line(1))], "2:0-2:1": [edit(line(1))] });
        clash.provide.mockImplementation((request) => {
            if (request.range.start.line === 2) late.cancel();
            return Promise.resolve([edit(line(1))]);
        });
        expect(await formatRanges(clash.features, TS, REQUEST, [line(0), line(2)], late.token)).toEqual([]);
        expect(clash.calls()).toEqual(["0:0-0:1", "2:0-2:1"]);
    });
});
