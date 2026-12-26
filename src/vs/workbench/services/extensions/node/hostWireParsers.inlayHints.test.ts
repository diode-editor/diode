import { describe, expect, it } from "vitest";

import { createRange } from "../../../../editor/common/core/iRange.ts";

import { wireToCoreInlayHintDetails, wireToCoreInlayHints } from "./hostWireParsers.ts";

const AT = { line: 2, character: 3 };
const ID = [4, 0] as const;
const RANGE = createRange(1, 0, 1, 3);

describe("wireToCoreInlayHints", () => {
    it("a string label stays; a part's value becomes the core's label; kind and paddings are carried", () => {
        expect(
            wireToCoreInlayHints([
                { cacheId: ID, position: AT, label: ": number", kind: 1, paddingLeft: true },
                { cacheId: ID, position: AT, label: [{ value: "a" }, { value: "b" }], kind: 2, paddingRight: true },
                { cacheId: ID, position: AT, label: "plain" },
            ]),
        ).toStrictEqual([
            { cacheId: ID, position: AT, label: ": number", kind: 1, paddingLeft: true },
            { cacheId: ID, position: AT, label: [{ label: "a" }, { label: "b" }], kind: 2, paddingRight: true },
            { cacheId: ID, position: AT, label: "plain" },
        ]);
    });

    it("a broken position, an unknown kind or a broken label costs only that hint", () => {
        expect(
            wireToCoreInlayHints([
                { cacheId: ID, position: { line: Number.NaN, character: 0 }, label: "x" },
                { cacheId: ID, position: { line: 0, character: "1" }, label: "x" },
                { cacheId: ID, position: { line: 0 }, label: "x" },
                { cacheId: ID, label: "x" },
                { cacheId: ID, position: AT, label: "x", kind: 0 },
                { cacheId: ID, position: AT, label: "x", kind: 3 },
                { cacheId: ID, position: AT, label: "x", kind: "1" },
                { cacheId: ID, position: AT, label: "x", kind: null },
                { cacheId: ID, position: AT, label: 7 },
                { cacheId: ID, position: AT },
                { cacheId: ID, position: AT, label: [{ value: 1 }] },
                { cacheId: ID, position: AT, label: [{ value: "a" }, { value: 1 }] },
                { cacheId: ID, position: AT, label: [null] },
                null,
                7,
                { cacheId: ID, position: AT, label: "kept" },
            ]),
        ).toStrictEqual([{ cacheId: ID, position: AT, label: "kept" }]);
    });

    it("only true is a padding", () => {
        expect(
            wireToCoreInlayHints([{ cacheId: ID, position: AT, label: "x", paddingLeft: 1, paddingRight: "yes" }]),
        ).toStrictEqual([{ cacheId: ID, position: AT, label: "x" }]);
    });

    it("a hint without an address is dropped: nothing could resolve it", () => {
        expect(
            wireToCoreInlayHints([
                { position: AT, label: "x" },
                { cacheId: 4, position: AT, label: "x" },
                { cacheId: [4], position: AT, label: "x" },
                { cacheId: [4, 0, 1], position: AT, label: "x" },
                { cacheId: [4, "0"], position: AT, label: "x" },
            ]),
        ).toEqual([]);
    });

    it("tooltips, text edits, part locations and commands reach the core's fields", () => {
        const part = {
            tooltip: { value: "**tip**", isTrusted: true },
            location: { uri: "file:///a.ts", range: RANGE },
            command: { id: "run", title: "Run" },
        };
        const rest = { tooltip: "tip", textEdits: [{ range: RANGE, text: ": T" }] };
        expect(
            wireToCoreInlayHints([{ cacheId: ID, position: AT, label: [{ value: "T", ...part }], ...rest }]),
        ).toStrictEqual([{ cacheId: ID, position: AT, label: [{ label: "T", ...part }], ...rest }]);
    });
});

describe("wireToCoreInlayHintDetails", () => {
    it("a broken field costs itself, the label stays", () => {
        const label = [
            { value: "a", tooltip: 7, location: { uri: 7, range: RANGE }, command: { id: "run" } },
            { value: "b", location: { uri: "file:///a.ts" } },
        ];
        expect(wireToCoreInlayHintDetails({ label, tooltip: 7, textEdits: "x" })).toStrictEqual({
            label: [{ label: "a" }, { label: "b" }],
        });
    });

    it("no reply or a broken label is null", () => {
        expect(wireToCoreInlayHintDetails(null)).toBeNull();
        expect(wireToCoreInlayHintDetails({ label: [{ value: "a" }, null], tooltip: "x" })).toBeNull();
    });
});
