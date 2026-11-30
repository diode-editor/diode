import { afterEach, describe, expect, it } from "vitest";

import { drawSelections } from "../../../../../TestUtils/snippetPane.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { SnippetController2 } from "../../../../editor/contrib/snippet/browser/snippetController2.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import {
    createSuggestApp,
    disposeSuggestApp,
    type SuggestContext,
} from "../../../browser/workbench.suggest.testUtils.ts";
import type { TextFileModel } from "../../../services/textfile/common/textFileModel.ts";

import { type InlineCompletionsService, InlineCompletionsServiceDIToken } from "./inlineCompletionsService.ts";

/**
 * Upstream `InlineCompletionItem.withEdit`: an edit that touches the suggestion's range grows the range, and
 * `inlineCompletionIsVisible` hides a suggestion whose range already holds its text. The XML extension (LemMinX)
 * answers `<tag>` with both an inline completion `</tag>` and an `insertSnippet("$0</tag>")` after the caret.
 */
describe("InlineCompletionsService — an edit that is not typing", () => {
    let ctx: SuggestContext;

    afterEach(() => {
        disposeSuggestApp(ctx);
    });

    async function start(text: string, insertText: string): Promise<void> {
        ctx = createSuggestApp(text);
        ctx.harness.workbench.focusEditor();
        ctx.testApp.sendKey("Ctrl+End");
        ctx.harness.container.get(LanguageFeaturesServiceDIToken).inlineCompletionsProvider.register("*", {
            provideInlineCompletions: () => Promise.resolve([{ insertText }]),
        });
        await ctx.harness.container.get(IConfigurationServiceDIToken).updateValue("editor.inlineSuggest.delay", 0);
        await inline().trigger();
        expect(inline().isOpen()).toBe(true);
    }

    function pane(): TextEditorPane<TextFileModel> {
        return ctx.activeEditor() as TextEditorPane<TextFileModel>;
    }

    function inline(): InlineCompletionsService {
        return ctx.harness.container.get(InlineCompletionsServiceDIToken);
    }

    function screen(): string {
        ctx.testApp.render();
        return ctx.testApp.backend.screenToString();
    }

    /** An extension's `insertSnippet` at the caret, which stays before the inserted text. */
    function insertAfterCaret(template: string): void {
        const { line, character } = pane().viewState.selections[0].active;
        SnippetController2.get(pane()).insert([{ range: createRange(line, character, line, character), template }], {});
    }

    it("the closing tag inserted after the caret is the suggestion's text: the ghost goes away", async () => {
        await start("<extra>", "</extra>");
        expect(screen()).toContain("<extra></extra>");
        insertAfterCaret("$0</extra>");
        expect(drawSelections(pane())).toBe("<extra>|</extra>");
        expect(inline().isOpen()).toBe(false);
        expect(screen()).toContain("<extra></extra>");
        expect(screen()).not.toContain("</extra></extra>");
    });

    it("inserted text that differs from the suggestion keeps the ghost before it", async () => {
        await start("<extra>", "</extra>");
        insertAfterCaret("$0x");
        expect(inline().isOpen()).toBe(true);
        expect(screen()).toContain("<extra></extra>x");
    });

    it("a provider range past the caret is the suggestion's range: its text counts", async () => {
        ctx = createSuggestApp("<extra>zz");
        ctx.harness.workbench.focusEditor();
        ctx.testApp.sendKey("Ctrl+End");
        ctx.testApp.sendKey("ArrowLeft");
        ctx.testApp.sendKey("ArrowLeft");
        ctx.harness.container.get(LanguageFeaturesServiceDIToken).inlineCompletionsProvider.register("*", {
            provideInlineCompletions: () =>
                Promise.resolve([{ insertText: "<extra></extra>zz", range: createRange(0, 0, 0, 9) }]),
        });
        await inline().trigger();
        expect(inline().isOpen()).toBe(true);
        insertAfterCaret("$0</extra>");
        expect(inline().isOpen()).toBe(false);
    });

    it("the text that was right of the caret before the suggestion does not count", async () => {
        ctx = createSuggestApp("<extra></extra>");
        ctx.harness.workbench.focusEditor();
        ctx.testApp.sendKey("Ctrl+Home");
        for (let i = 0; i < 7; i++) ctx.testApp.sendKey("ArrowRight");
        ctx.harness.container.get(LanguageFeaturesServiceDIToken).inlineCompletionsProvider.register("*", {
            provideInlineCompletions: () => Promise.resolve([{ insertText: "</extra>" }]),
        });
        await inline().trigger();
        expect(inline().isOpen()).toBe(true);
        expect(screen()).toContain("<extra></extra></extra>");
    });
});
