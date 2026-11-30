import { afterEach, describe, expect, it, vi } from "vitest";

import { drawSelections, snippetPane } from "../../../../../TestUtils/snippetPane.ts";
import type { TextEditorPane } from "../../../../workbench/browser/parts/editor/textEditorPane.ts";
import type { TextFileModel } from "../../../../workbench/services/textfile/common/textFileModel.ts";
import { createRange, type IRange } from "../../../common/core/iRange.ts";
import { createCursorSelection, selectionToRange } from "../../../common/core/iSelection.ts";

import { SnippetController2 } from "./snippetController2.ts";

// Upstream `snippetController2.test.ts` (`insert, nested …`, #27543, #58267) and `snippetSession.test.ts`
// (`snippets, merge …`) by meaning, on a real pane.

const at = (line: number, character: number): IRange => createRange(line, character, line, character);

const panes: TextEditorPane<TextFileModel>[] = [];

interface IHarness {
    readonly pane: TextEditorPane<TextFileModel>;
    readonly controller: SnippetController2;
    /** The text with the selections drawn: `[` anchor, `]` active, `|` a caret. */
    frame(): string;
    /** Upstream `insert(template)`: the template at every selection, as a completion inserts it. */
    insert(template: string): boolean;
    type(text: string): void;
    /** Whether the session is on, and whether it has a previous tab stop. */
    keys(): readonly [boolean, boolean];
}

function setup(text: string, template: string, ranges: readonly IRange[] = [at(0, text.length)]): IHarness {
    const pane = snippetPane(text);
    panes.push(pane);
    const controller = SnippetController2.get(pane);
    controller.apply(
        ranges.map((range) => ({ range, template })),
        {},
    );
    return {
        pane,
        controller,
        frame: () => drawSelections(pane),
        insert: (nested) =>
            controller.insert(
                pane.viewState.selections.map((selection) => ({
                    range: selectionToRange(selection),
                    template: nested,
                })),
                {},
            ),
        type: (typed) => {
            pane.pushUndo(pane.viewState.type(typed));
        },
        keys: () => [controller.isInSnippet, controller.hasPrevTabstop],
    };
}

afterEach(() => {
    for (const pane of panes.splice(0)) {
        SnippetController2.get(pane).cancel();
        pane.dispose();
    }
});

describe("SnippetController2.insert: a snippet nested in the session", () => {
    it("Tab walks the nested tab stops, its `$0`, then the outer ones; Shift+Tab back across", () => {
        const h = setup("", "for (${1:i}; ${2:n}) {\n\t$0\n}");
        expect(h.insert("${1:a}-${2:b}")).toBe(true);
        expect(h.frame()).toBe("for ([a]-b; n) {\n    \n}");
        expect(h.keys()).toEqual([true, false]);
        h.controller.next();
        expect(h.frame()).toBe("for (a-[b]; n) {\n    \n}");
        h.controller.next();
        expect(h.frame()).toBe("for (a-b|; n) {\n    \n}");
        h.controller.next();
        expect(h.frame()).toBe("for (a-b; [n]) {\n    \n}");
        expect(h.keys()).toEqual([true, true]);
        h.controller.prev();
        expect(h.frame()).toBe("for (a-b|; n) {\n    \n}");
        h.controller.prev();
        h.controller.prev();
        expect(h.frame()).toBe("for ([a]-b; n) {\n    \n}");
        expect(h.keys()).toEqual([true, false]);
        h.controller.next();
        h.controller.next();
        h.controller.next();
        h.controller.next();
        expect(h.frame()).toBe("for (a-b; n) {\n    |\n}");
        expect(h.controller.isInSnippet).toBe(false);
    });

    it("into a tab stop after the first: Shift+Tab from the nested one goes to the outer one before", () => {
        const h = setup("", "${1:x} ${2:y} ${3:z}");
        h.controller.next();
        h.insert("<${1:a}>");
        expect(h.frame()).toBe("x <[a]> z");
        h.controller.prev();
        expect(h.frame()).toBe("[x] <a> z");
        h.controller.next();
        expect(h.frame()).toBe("x <[a]> z");
        h.controller.next();
        expect(h.frame()).toBe("x <a>| z");
        h.controller.next();
        expect(h.frame()).toBe("x <a> [z]");
    });

    it("a nested snippet without `$0` gets one at its end", () => {
        const h = setup("", "(${1:x}, ${2:y})");
        h.insert("${1:a}");
        h.controller.next();
        expect(h.frame()).toBe("(a|, y)");
        h.controller.next();
        expect(h.frame()).toBe("(a, [y])");
    });

    it("one nested snippet per caret: in each line, `$0` of the nested one, then the session ends (upstream `insert, nested snippet`)", () => {
        const h = setup("1\n2", "${1:foobar}$0", [at(0, 1), at(1, 1)]);
        expect(h.frame()).toBe("1[foobar]\n2[foobar]");
        h.insert("far$1boo$0");
        expect(h.frame()).toBe("1far|boo\n2far|boo");
        expect(h.keys()).toEqual([true, false]);
        h.controller.next();
        expect(h.frame()).toBe("1farboo|\n2farboo|");
        expect(h.keys()).toEqual([true, true]);
        h.controller.next();
        expect(h.controller.isInSnippet).toBe(false);
    });

    it("a snippet of only text and `$0` at its end goes in as text, the session stays (upstream `insert, nested trivial snippet`)", () => {
        const h = setup("", "${1:foo}bar$0");
        h.insert("FOO$0");
        expect(h.frame()).toBe("FOO|bar");
        expect(h.keys()).toEqual([true, false]);
        // Still the outer tab stop, grown over the text: a merge would have left only an empty `$0` at its end.
        h.pane.viewState.selections = [createCursorSelection(0, 1)];
        expect(h.controller.isInSnippet).toBe(true);
        h.controller.next();
        expect(h.frame()).toBe("FOObar|");
        expect(h.controller.isInSnippet).toBe(false);
    });

    it("plain text goes in as text, the session stays (upstream `insert, nested plain text`)", () => {
        const h = setup("", "${1:foobar} ${2:x}");
        h.insert("farboo");
        expect(h.frame()).toBe("farboo| x");
        expect(h.keys()).toEqual([true, false]);
        h.controller.next();
        expect(h.frame()).toBe("farboo [x]");
    });

    it("a `$0` before the end is merged: the caret on it", () => {
        const h = setup("", "${1:foo} ${2:x}");
        h.insert("$0A");
        expect(h.frame()).toBe("|A x");
        expect(h.controller.isInSnippet).toBe(true);
        h.controller.next();
        expect(h.frame()).toBe("A [x]");
    });

    it("the same snippet nested into itself, Tab and Shift+Tab through both (upstream #27543)", () => {
        const h = setup("", "1_calize(${1:nl}, '${2:value}')$0");
        expect(h.frame()).toBe("1_calize([nl], 'value')");
        h.insert("2_calize(${1:nl}, '${2:value}')$0");
        expect(h.frame()).toBe("1_calize(2_calize([nl], 'value'), 'value')");
        h.controller.next();
        expect(h.frame()).toBe("1_calize(2_calize(nl, '[value]'), 'value')");
        h.controller.next();
        expect(h.frame()).toBe("1_calize(2_calize(nl, 'value')|, 'value')");
        h.controller.next();
        expect(h.frame()).toBe("1_calize(2_calize(nl, 'value'), '[value]')");
        h.controller.prev();
        expect(h.frame()).toBe("1_calize(2_calize(nl, 'value')|, 'value')");
    });

    it("the nested tab stops come in their own order (upstream #58267)", () => {
        const h = setup("", "\\pth{$1}$0");
        h.insert("\\itv{${1:left}}{${2:right}}{${3:left_value}}{${4:right_value}}$0");
        const walked = [h.frame()];
        for (let i = 0; i < 5; i++) {
            h.controller.next();
            walked.push(h.frame());
        }
        expect(walked).toEqual([
            "\\pth{\\itv{[left]}{right}{left_value}{right_value}}",
            "\\pth{\\itv{left}{[right]}{left_value}{right_value}}",
            "\\pth{\\itv{left}{right}{[left_value]}{right_value}}",
            "\\pth{\\itv{left}{right}{left_value}{[right_value]}}",
            "\\pth{\\itv{left}{right}{left_value}{right_value}|}",
            "\\pth{\\itv{left}{right}{left_value}{right_value}}|",
        ]);
        expect(h.controller.isInSnippet).toBe(false);
    });

    it("into a placeholder nested in another: the enclosing one grows with it (upstream `snippets, merge`)", () => {
        const h = setup("", "This ${1:is ${2:nested}}.$0");
        h.controller.next();
        expect(h.frame()).toBe("This is [nested].");
        h.insert("really ${1:nested}$0");
        expect(h.frame()).toBe("This is really [nested].");
        h.controller.next();
        expect(h.frame()).toBe("This is really nested|.");
        h.type("AAA");
        h.controller.prev();
        expect(h.frame()).toBe("This is really [nested]AAA.");
        h.controller.prev();
        expect(h.frame()).toBe("This [is really nestedAAA].");
    });

    it("an empty tab stop inside the replaced placeholder goes with it too", () => {
        const h = setup("", "${1:foo $2} ${3:baz}");
        h.insert("${1:x}");
        h.controller.next();
        expect(h.frame()).toBe("x| baz");
        h.controller.next();
        expect(h.frame()).toBe("x [baz]");
    });

    it("the tab stops inside the replaced placeholder go with it", () => {
        const h = setup("", "${1:foo ${2:bar}} ${3:baz}");
        h.insert("${1:x}");
        expect(h.frame()).toBe("[x] baz");
        h.controller.next();
        expect(h.frame()).toBe("x| baz");
        h.controller.next();
        expect(h.frame()).toBe("x [baz]");
    });

    it("mirrors of the nested snippet are selected together (upstream `merge preserves mirrors in nested snippet`)", () => {
        const h = setup("", "(${1:x})");
        h.insert("${1:y}-${1}");
        expect(h.frame()).toBe("([y]-[y])");
    });

    it("into a tab stop with mirrors: every mirror gets the snippet, and they stay mirrors", () => {
        const h = setup("", "${1:x} = $1;");
        expect(h.frame()).toBe("[x] = [x];");
        h.insert("${1:a}.${2:b}");
        expect(h.frame()).toBe("[a].b = [a].b;");
        h.type("Q");
        expect(h.frame()).toBe("Q|.b = Q|.b;");
        h.controller.next();
        expect(h.frame()).toBe("Q.[b] = Q.[b];");
    });

    it("a choice of the nested snippet is the active choice on its tab stop", () => {
        const h = setup("", "${1:x} ${2:y}");
        h.insert("${1|one,two|}");
        expect(h.frame()).toBe("[one] y");
        expect(h.controller.activeChoice?.choice.options.map(({ value }) => value)).toEqual(["one", "two"]);
        expect(h.controller.activeChoice?.range).toEqual(createRange(0, 0, 0, 3));
    });

    it("the frame shows the nested tab stops and the nested `$0`, not the replaced one", () => {
        const h = setup("", "${1:x} ${2:y}");
        h.insert("${1:a}-$0 ${2:b}");
        expect(h.pane.viewState.snippetTabstopRanges).toEqual([
            createRange(0, 0, 0, 1),
            createRange(0, 2, 0, 2),
            createRange(0, 3, 0, 4),
            createRange(0, 5, 0, 6),
        ]);
    });

    it("merging again and again keeps one caret (upstream #279349)", () => {
        const h = setup("", "\\sin(${1:x}) ");
        for (let i = 0; i < 25; i++) {
            h.insert("\\sin(${1:x}) ");
            expect(h.pane.viewState.selections).toHaveLength(1);
        }
        expect(h.frame()).toBe(`${"\\sin(".repeat(26)}[x]${") ".repeat(26)}`);
    });

    it("fewer carets than the current tab stop has placeholders: text, no merge", () => {
        // The one caret in a later tab stop keeps the session, on the current one.
        const h = setup("", "${1:a} ${1:a} ${2:b}");
        h.pane.viewState.selections = [createCursorSelection(0, 4)];
        expect(h.controller.isInSnippet).toBe(true);
        h.insert("${1:nested}$0");
        expect(h.frame()).toBe("a a nested|b");
        expect(h.controller.isInSnippet).toBe(true);
    });

    it("undo of the nested insert puts the outer session back on its tab stop", () => {
        const h = setup("", "${1:i} ${2:n}");
        h.insert("${1:a}-${2:b}");
        h.controller.next();
        expect(h.frame()).toBe("a-[b] n");
        h.pane.undo();
        expect(h.frame()).toBe("[i] n");
        expect(h.keys()).toEqual([true, false]);
        expect(h.pane.viewState.snippetTabstopRanges).toEqual([createRange(0, 0, 0, 1), createRange(0, 2, 0, 3)]);
        h.controller.next();
        expect(h.frame()).toBe("i [n]");
        h.pane.undo();
        expect(h.controller.isInSnippet).toBe(false);
        expect(h.pane.viewState.document.getText()).toBe("");
    });

    it("after the undo the outer tab stop grows again when typing at its end", () => {
        const h = setup("", "${1:i} ${2:n}");
        h.insert("${1:a}-${2:b}");
        h.pane.undo();
        h.pane.viewState.selections = [createCursorSelection(0, 1)];
        h.type("Q");
        expect(h.controller.isInSnippet).toBe(true);
        h.controller.next();
        expect(h.frame()).toBe("iQ [n]");
    });

    it("the decorations of a merge go with its undo, and all of them with the session", () => {
        const pane = snippetPane("");
        panes.push(pane);
        const { document } = pane.model;
        const live = new Set<string>();
        const delta = document.deltaDecorations.bind(document);
        vi.spyOn(document, "deltaDecorations").mockImplementation((oldIds, decorations) => {
            for (const id of oldIds) live.delete(id);
            const ids = delta(oldIds, decorations);
            for (const id of ids) live.add(id);
            return ids;
        });
        const controller = SnippetController2.get(pane);
        controller.apply([{ range: at(0, 0), template: "${1:i} ${2:n}" }], {});
        const outer = live.size;
        controller.insert([{ range: createRange(0, 0, 0, 1), template: "${1:a}-${2:b}" }], {});
        expect(live.size).toBe(outer + 3);
        pane.undo();
        expect(live.size).toBe(outer);
        controller.insert([{ range: createRange(0, 0, 0, 1), template: "${1:a}" }], {});
        controller.cancel();
        expect(live.size).toBe(0);
    });

    it("the nested insert focuses the editor and reveals its first tab stop", () => {
        const h = setup("", "${1:a} ${2:b}");
        h.pane.viewState.viewportHeight = 10;
        const focus = vi.spyOn(h.pane, "focusEditor");
        h.insert(`${"\n".repeat(50)}\${1:x}`);
        expect(focus).toHaveBeenCalledTimes(1);
        expect(h.pane.viewState.scrollTop).toBe(41);
    });

    it("undo of the nested insert from a caret past the end of the restored line: the session is back too", () => {
        // The undo first clamps the caret into the shorter line, then restores the selection.
        const h = setup("", "(${1:value}, ${2:label})");
        h.insert("${1:a}-${2:bbbbbbbbbbbbbbbb}");
        h.controller.next();
        h.controller.next();
        expect(h.frame()).toBe("(a-bbbbbbbbbbbbbbbb|, label)");
        h.pane.undo();
        expect(h.frame()).toBe("([value], label)");
        h.controller.next();
        expect(h.frame()).toBe("(value, [label])");
    });

    it("undo of typing in the nested snippet keeps it; the next undo takes it away", () => {
        const h = setup("", "${1:i} ${2:n}");
        h.type("q");
        // As a completion: over the word typed.
        h.controller.insert([{ range: createRange(0, 0, 0, 1), template: "${1:a}" }], { undoStopBefore: true });
        expect(h.frame()).toBe("[a] n");
        h.type("Z");
        h.pane.undo();
        expect(h.frame()).toBe("[a] n");
        h.pane.undo();
        expect(h.frame()).toBe("q| n");
        expect(h.controller.isInSnippet).toBe(true);
        h.controller.next();
        expect(h.frame()).toBe("q [n]");
    });

    it("the nested snippet's lines get the indentation of its line, unless it keeps its whitespace", () => {
        const h = setup("  ", "x(${1:a}) ${2:z}");
        h.insert("{\n\t${1:b}\n}");
        expect(h.frame()).toBe("  x({\n    [b]\n  }) z");
        const k = setup("  ", "x(${1:a}) ${2:z}");
        k.controller.insert([{ range: selectionToRange(k.pane.viewState.selections[0]), template: "{\n\t${1:b}\n}" }], {
            keepWhitespace: true,
        });
        expect(k.frame()).toBe("  x({\n\t[b]\n}) z");
    });

    it("the variables of the nested snippet read its own selection and caret", () => {
        const h = setup("", "${1:word} ${2:z}");
        h.insert("<${1:$TM_SELECTED_TEXT}:$CURSOR_INDEX>");
        expect(h.frame()).toBe("<[word]:0> z");
    });

    it("with no session, insert starts one", () => {
        const pane = snippetPane("");
        panes.push(pane);
        const controller = SnippetController2.get(pane);
        controller.insert([{ range: at(0, 0), template: "${1:a} ${2:b}" }], {});
        expect(drawSelections(pane)).toBe("[a] b");
        expect(controller.isInSnippet).toBe(true);
    });

    it("outside the tab stops the session is over: insert starts a new one", () => {
        const h = setup("", "${1:a} ${2:b}$0 ");
        h.pane.viewState.selections = [createCursorSelection(0, 4)];
        expect(h.controller.isInSnippet).toBe(false);
        h.insert("${1:x}${2:y}");
        expect(h.frame()).toBe("a b [x]y");
        h.controller.next();
        h.controller.next();
        expect(h.controller.isInSnippet).toBe(false);
    });

    it("overlapping ranges change nothing and keep the session", () => {
        const h = setup("abc", "${1:a} ${2:b}");
        expect(
            h.controller.insert(
                [
                    { range: createRange(0, 0, 0, 2), template: "${1:x}" },
                    { range: createRange(0, 1, 0, 3), template: "${1:y}" },
                ],
                {},
            ),
        ).toBe(false);
        expect(h.frame()).toBe("abc[a] b");
        expect(h.controller.isInSnippet).toBe(true);
    });
});
