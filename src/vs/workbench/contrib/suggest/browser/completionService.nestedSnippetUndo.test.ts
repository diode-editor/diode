import { afterEach, describe, expect, it, vi } from "vitest";

import { typeText } from "../../../../../TestUtils/domQueries.ts";
import { drawSelections } from "../../../../../TestUtils/snippetPane.ts";
import {
    CompletionItemInsertTextRule,
    type ICoreCompletionItem,
} from "../../../../editor/common/languages/iCompletionSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { SnippetController2 } from "../../../../editor/contrib/snippet/browser/snippetController2.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import {
    createSuggestApp,
    disposeSuggestApp,
    type SuggestContext,
} from "../../../browser/workbench.suggest.testUtils.ts";
import type { TextFileModel } from "../../../services/textfile/common/textFileModel.ts";

function snippetItem(label: string, insertText: string): ICoreCompletionItem {
    return { label, insertText, insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet };
}

// #1294 spec: Ctrl+Z of the nested insert puts the outer session back on the tab stop it was nested in, also when
// Tab has already taken the caret on. It goes wrong when the caret, before Ctrl+Z, is past the end of its line as
// the undo leaves it: the session ends, and Tab inserts spaces. Live (fixture `completion-snippet`, the PR's
// how-to-reproduce): `log` → `pai` → `pair` → Tab, Tab → Ctrl+Z → `console.log(pai, label);`, Tab → spaces.
describe("CompletionService — Ctrl+Z of a nested snippet after Tab moved on", () => {
    let ctx: SuggestContext;

    afterEach(() => {
        disposeSuggestApp(ctx);
    });

    function pane(): TextEditorPane<TextFileModel> {
        return ctx.activeEditor() as TextEditorPane<TextFileModel>;
    }

    async function acceptFirst(items: readonly ICoreCompletionItem[]): Promise<void> {
        ctx.harness.container.get(LanguageFeaturesServiceDIToken).completionProvider.register("*", {
            triggerCharacters: [],
            provideCompletionItems: () => Promise.resolve({ items, isIncomplete: false }),
        });
        const before = pane().getText();
        await ctx.completion.trigger();
        expect(ctx.completion.isOpen()).toBe(true);
        ctx.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(pane().getText()).not.toBe(before);
        });
    }

    /** `log` → the outer snippet; `pai` typed in its first tab stop → `pair` nested in it. */
    async function nest(outer: string): Promise<void> {
        ctx = createSuggestApp("lo");
        ctx.harness.workbench.focusEditor();
        ctx.testApp.sendKey("Ctrl+End");
        await acceptFirst([snippetItem("log", outer)]);
        typeText(ctx.testApp, "pai");
        await acceptFirst([snippetItem("pair", "[${1:left}, ${2:right}]")]);
    }

    it("from the nested `$0`: the outer session is on its tab stop again", async () => {
        await nest("console.log(${1:value}, ${2:label});$0");
        ctx.testApp.sendKey("Tab");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("console.log([left, right]|, label);");
        ctx.testApp.sendKey("Ctrl+Z");
        expect(drawSelections(pane())).toBe("console.log(pai|, label);");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(true);
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("console.log(pai, [label]);");
    });

    it("from the outer tab stop after the nested snippet: the session is back on the tab stop it was nested in", async () => {
        await nest("console.log(${1:value}, ${2:label});$0");
        ctx.testApp.sendKey("Tab");
        ctx.testApp.sendKey("Tab");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("console.log([left, right], [label]);");
        ctx.testApp.sendKey("Ctrl+Z");
        expect(drawSelections(pane())).toBe("console.log(pai|, label);");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(true);
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("console.log(pai, [label]);");
    });

    it("from the nested `$0`, the rest of the line long enough: the outer session is on (the contrast)", async () => {
        await nest("console.log(${1:value}, ${2:label}); // a comment");
        ctx.testApp.sendKey("Tab");
        ctx.testApp.sendKey("Tab");
        ctx.testApp.sendKey("Ctrl+Z");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(true);
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("console.log(pai, [label]); // a comment");
    });
});
