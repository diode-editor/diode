import { describe, expect, it } from "vitest";

import { createRange } from "../../../common/core/iRange.ts";

import { createCombinedWorkspaceEdit, sortEditsByYieldTo } from "./edit.ts";

const URI = "file:///a.txt";
const A = createRange(0, 0, 0, 1);
const B = createRange(1, 0, 1, 0);
const OTHER = [{ resource: "file:///b.txt", edits: [{ range: B, text: "b" }] }];

describe("createCombinedWorkspaceEdit", () => {
    it("a string goes in at every range as an escaped snippet with the caret at its end", () => {
        expect(createCombinedWorkspaceEdit(URI, [A, B], { insertText: "$x}" })).toEqual([
            {
                resource: URI,
                edits: [
                    { range: A, text: "\\$x\\}$0", insertAsSnippet: true },
                    { range: B, text: "\\$x\\}$0", insertAsSnippet: true },
                ],
            },
        ]);
    });

    it("a snippet goes in as it is, followed by the additional edit", () => {
        const edit = createCombinedWorkspaceEdit(URI, [A], {
            insertText: { snippet: "${1:x}" },
            additionalEdit: OTHER,
        });
        expect(edit).toEqual([
            { resource: URI, edits: [{ range: A, text: "${1:x}", insertAsSnippet: true }] },
            ...OTHER,
        ]);
    });

    it("an empty text leaves only the additional edit, or nothing", () => {
        expect(createCombinedWorkspaceEdit(URI, [A], { insertText: "", additionalEdit: OTHER })).toEqual(OTHER);
        expect(createCombinedWorkspaceEdit(URI, [A], { insertText: { snippet: "" } })).toEqual([]);
    });
});

/** Upstream `editSort.test.ts`. */
describe("[api:DocumentPasteEdit.yieldTo] sortEditsByYieldTo", () => {
    const edit = (kind: string, ...yieldTo: string[]) => ({ kind, yieldTo });
    const sorted = (...edits: { kind: string; yieldTo?: string[] }[]) => sortEditsByYieldTo(edits).map((e) => e.kind);

    it("nothing to yield to keeps the order", () => {
        expect(sorted()).toEqual([]);
        expect(sorted({ kind: "a" }, edit("b"), edit("c", "x"))).toEqual(["a", "b", "c"]);
    });

    it("an edit goes after the ones it yields to, through a chain too", () => {
        expect(sorted(edit("a", "b"), edit("b"))).toEqual(["b", "a"]);
        expect(sorted(edit("a", "b"), edit("b", "c"), edit("c"), edit("d"))).toEqual(["c", "b", "a", "d"]);
    });

    it("yielding to a kind covers its sub-kinds, not its parents or a common prefix", () => {
        expect(sorted(edit("a", "text"), edit("text.plain"))).toEqual(["text.plain", "a"]);
        expect(sorted(edit("a", "text.plain"), edit("text"))).toEqual(["a", "text"]);
        expect(sorted(edit("a", "text"), edit("textual"))).toEqual(["a", "textual"]);
        expect(sorted(edit("a", ""), edit("b"))).toEqual(["b", "a"]);
    });

    it("a cycle and an edit yielding to itself lose nothing", () => {
        expect(sorted(edit("a", "b"), edit("b", "a"), edit("c", "c"))).toHaveLength(3);
    });
});
