import { afterEach, describe, expect, it, vi } from "vitest";

import { typeText } from "../../../../../TestUtils/domQueries.ts";
import { drawSelections } from "../../../../../TestUtils/snippetPane.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import type {
    ICoreInlineCompletionItem,
    IInlineCompletionRequest,
} from "../../../../editor/common/languages/iInlineCompletionSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { SnippetController2 } from "../../../../editor/contrib/snippet/browser/snippetController2.ts";
import { ClipboardDIToken } from "../../../../platform/clipboard/common/iClipboard.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import {
    createSuggestApp,
    disposeSuggestApp,
    type SuggestContext,
} from "../../../browser/workbench.suggest.testUtils.ts";
import type { TextFileModel } from "../../../services/textfile/common/textFileModel.ts";

import { type InlineCompletionsService, InlineCompletionsServiceDIToken } from "./inlineCompletionsService.ts";

/** Over the typed `lo`. */
const CALL: ICoreInlineCompletionItem = {
    insertText: "log(${1:msg}, ${2:level})$0",
    isSnippet: true,
    range: createRange(0, 0, 0, 2),
};

function snippetItem(template: string, extra: Partial<ICoreInlineCompletionItem> = {}): ICoreInlineCompletionItem {
    return { insertText: template, isSnippet: true, ...extra };
}

/** Edges of a snippet item: choices, nested tab stops, non-ASCII text, Escape, undo inside a session. */
describe("InlineCompletionsService — a snippet item, edges", () => {
    let ctx: SuggestContext;
    let requests: IInlineCompletionRequest[];

    afterEach(() => {
        disposeSuggestApp(ctx);
    });

    /** `text` with the caret at the end; the provider answers every request with `items`. */
    async function start(text: string, items: readonly ICoreInlineCompletionItem[]): Promise<void> {
        ctx = createSuggestApp(text);
        ctx.harness.workbench.focusEditor();
        ctx.testApp.sendKey("Ctrl+End");
        requests = [];
        ctx.harness.container.get(LanguageFeaturesServiceDIToken).inlineCompletionsProvider.register("*", {
            provideInlineCompletions: (request) => {
                requests.push(request);
                return Promise.resolve(items);
            },
        });
        await ctx.harness.container.get(IConfigurationServiceDIToken).updateValue("editor.inlineSuggest.delay", 0);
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

    async function showGhost(): Promise<void> {
        await inline().trigger();
        expect(inline().isOpen()).toBe(true);
    }


    it("a choice tab stop: the ghost shows its first option, Tab selects it", async () => {
        await start("lo", [snippetItem("log(${1|info,warn|})", { range: createRange(0, 0, 0, 2) })]);
        await showGhost();
        expect(screen()).toContain("log(info)");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("log([info])");
    });

    it("nested placeholders: the ghost is their text, Tab goes to the outer one, then the inner one", async () => {
        await start("lo", [snippetItem("log(${1:a${2:b}})", { range: createRange(0, 0, 0, 2) })]);
        await showGhost();
        expect(screen()).toContain("log(ab)");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("log([ab])");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("log(a[b])");
    });

    it("non-ASCII text of the template shows and goes in unchanged", async () => {
        await start("lo", [snippetItem("log(${1:привет}, 🙂)", { range: createRange(0, 0, 0, 2) })]);
        await showGhost();
        expect(screen()).toContain("log(привет, 🙂)");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("log([привет], 🙂)");
    });

    it("after Escape hides the ghost, Tab is an ordinary Tab and starts no session", async () => {
        await start("lo", [CALL]);
        await showGhost();
        ctx.testApp.sendKey("Escape");
        expect(inline().isOpen()).toBe(false);
        ctx.testApp.sendKey("Tab");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
        expect(pane().getText()).not.toContain("log(");
    });

    it("Tab through every tab stop ends the session at $0", async () => {
        await start("lo", [CALL]);
        await showGhost();
        ctx.testApp.sendKey("Tab");
        ctx.testApp.sendKey("Tab");
        ctx.testApp.sendKey("Tab");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
        expect(drawSelections(pane())).toBe("log(msg, level)|");
    });

    it("with suppressInSnippetMode false, an item accepted inside a session is its own undo step", async () => {
        await start("lo", [CALL]);
        await ctx.harness.container
            .get(IConfigurationServiceDIToken)
            .updateValue("editor.inlineSuggest.suppressInSnippetMode", false);
        await showGhost();
        ctx.testApp.sendKey("Tab");
        ctx.harness.container.get(LanguageFeaturesServiceDIToken).inlineCompletionsProvider.register("*", {
            provideInlineCompletions: () => Promise.resolve([snippetItem("g(${1:x})")]),
        });
        typeText(ctx.testApp, "lo");
        await showGhost();
        ctx.testApp.sendKey("Tab");
        expect(pane().getText()).toBe("log(log(x), level)");
        ctx.testApp.sendKey("Ctrl+Z");
        expect(pane().getText()).toBe("log(lo, level)");
    });
});
