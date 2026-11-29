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

/** Upstream `inlineCompletionsModel.accept` for an item with `snippetInfo`, and `suppressInSnippetMode`. */
describe("InlineCompletionsService — a snippet item", () => {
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

    it("the ghost is the text of the template, without its placeholder syntax", async () => {
        await start("lo", [CALL]);
        await showGhost();
        const frame = screen();
        expect(frame).toContain("log(msg, level)");
        expect(frame).not.toContain("${1");
    });

    it("Tab inserts the template as a snippet: the caret on the first tab stop, Tab moves on", async () => {
        await start("lo", [CALL]);
        await showGhost();
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("log([msg], level)");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(true);
        typeText(ctx.testApp, "x");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("log(x, [level])");
        expect(screen()).toContain("log(x, level)");
    });

    it("the accept is one undo step back to the typed text", async () => {
        await start("lo", [CALL]);
        await showGhost();
        ctx.testApp.sendKey("Tab");
        ctx.testApp.sendKey("Ctrl+Z");
        expect(pane().getText()).toBe("lo");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
    });

    it("without a range the template goes in at the caret, after the typed text", async () => {
        await start("x = ", [snippetItem("f(${1:a})")]);
        await showGhost();
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("x = f([a])");
    });

    it("typing that matches the ghost shrinks it, Tab inserts the whole template over the typed part", async () => {
        await start("", [{ ...CALL, range: createRange(0, 0, 0, 0) }]);
        await showGhost();
        typeText(ctx.testApp, "log(");
        expect(inline().isOpen()).toBe(true);
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("log([msg], level)");
    });

    it("the snippet's lines get the indentation of the line", async () => {
        await start("    if", [snippetItem("if {\n\t$1\n}", { range: createRange(0, 4, 0, 6) })]);
        await showGhost();
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("    if {\n        |\n    }");
    });

    it("a template of plain text goes in as text, with no session", async () => {
        await start("lo", [snippetItem("log\\$x", { range: createRange(0, 0, 0, 2) })]);
        await showGhost();
        expect(screen()).toContain("log$x");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("log$x|");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
    });

    it("a template of plain text keeps its lines as they are, as a plain item does", async () => {
        await start("    if", [snippetItem("if {\n\tx\n}", { range: createRange(0, 4, 0, 6) })]);
        await showGhost();
        ctx.testApp.sendKey("Tab");
        expect(pane().getText()).toBe("    if {\n\tx\n}");
    });

    it("a plain string item is not a template: `$1` stays text", async () => {
        await start("co", [{ insertText: "cost $1", range: createRange(0, 0, 0, 2) }]);
        await showGhost();
        expect(screen()).toContain("cost $1");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("cost $1|");
    });

    it("the accept of a snippet with no tab stop to stay on does not ask for a suggestion again", async () => {
        await start("f", [snippetItem("foo()$0", { range: createRange(0, 0, 0, 1) })]);
        await showGhost();
        requests.length = 0;
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("foo()|");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(requests).toEqual([]);
    });

    it("$CLIPBOARD is read before the insert", async () => {
        await start("", [snippetItem("say($CLIPBOARD$1)")]);
        await ctx.harness.container.get(ClipboardDIToken).writeText("hi");
        await showGhost();
        ctx.testApp.sendKey("Tab");
        await vi.waitFor(() => {
            expect(drawSelections(pane())).toBe("say(hi|)");
        });
    });

    describe("editor.inlineSuggest.suppressInSnippetMode", () => {
        /** A snippet session on `log(msg, level)`, then a key typed into its first tab stop. */
        async function typeInSession(suppress?: boolean): Promise<void> {
            await start("lo", [CALL]);
            if (suppress !== undefined) {
                // In the language's section: the setting is read for the editor's language.
                await ctx.harness.container
                    .get(IConfigurationServiceDIToken)
                    .updateValue(`[${pane().languageId}]`, { "editor.inlineSuggest.suppressInSnippetMode": suppress });
            }
            await showGhost();
            ctx.testApp.sendKey("Tab");
            expect(SnippetController2.get(pane()).isInSnippet).toBe(true);
            requests.length = 0;
            typeText(ctx.testApp, "m");
        }

        it("by default nothing is requested in a snippet session, explicitly neither, and Tab moves to the next tab stop", async () => {
            await typeInSession();
            await new Promise((resolve) => setTimeout(resolve, 20));
            await inline().trigger();
            expect(requests).toEqual([]);
            expect(inline().isOpen()).toBe(false);
            ctx.testApp.sendKey("Tab");
            expect(drawSelections(pane())).toBe("log(m, [level])");
        });

        it("false shows the suggestion in a session, and Tab accepts it", async () => {
            await typeInSession(false);
            await vi.waitFor(() => {
                expect(requests.length).toBeGreaterThan(0);
            });
            // The provider's range no longer matches the line: an explicit answer at the caret.
            ctx.harness.container.get(LanguageFeaturesServiceDIToken).inlineCompletionsProvider.register("*", {
                provideInlineCompletions: () => Promise.resolve([{ insertText: "sg" }]),
            });
            await showGhost();
            expect(screen()).toContain("log(msg, level)");
            ctx.testApp.sendKey("Tab");
            expect(pane().getText()).toBe("log(msg, level)");
        });
    });
});
