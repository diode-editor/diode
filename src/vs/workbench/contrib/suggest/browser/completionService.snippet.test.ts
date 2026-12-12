import { afterEach, describe, expect, it, vi } from "vitest";

import { typeText } from "../../../../../TestUtils/domQueries.ts";
import { drawSelections } from "../../../../../TestUtils/snippetPane.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { createCursorSelection } from "../../../../editor/common/core/iSelection.ts";
import {
    CompletionItemInsertTextRule,
    type ICoreCompletionItem,
    type ICoreResolvedCompletion,
} from "../../../../editor/common/languages/iCompletionSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { SnippetController2 } from "../../../../editor/contrib/snippet/browser/snippetController2.ts";
import { ClipboardDIToken } from "../../../../platform/clipboard/common/iClipboard.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import {
    createSuggestApp,
    disposeSuggestApp,
    type SuggestContext,
} from "../../../browser/workbench.suggest.testUtils.ts";
import type { TextFileModel } from "../../../services/textfile/common/textFileModel.ts";

import { CompletionServiceDIToken } from "./completionService.ts";

const FOR_LOOP = "for (${1:i} = 0; $1 < ${2:n}; $1++) {\n\t$0\n}";

function snippetItem(label: string, insertText: string, extra: Partial<ICoreCompletionItem> = {}): ICoreCompletionItem {
    return { label, insertText, insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet, ...extra };
}

/** Upstream `suggestController._insertSuggestion` → `SnippetController2.insert` for an item with `InsertAsSnippet`. */
describe("CompletionService — a snippet item", () => {
    let ctx: SuggestContext;

    afterEach(() => {
        disposeSuggestApp(ctx);
    });

    /** `text` with the caret at the end. */
    function start(text: string): void {
        ctx = createSuggestApp(text);
        ctx.harness.workbench.focusEditor();
        ctx.testApp.sendKey("Ctrl+End");
    }

    function pane(): TextEditorPane<TextFileModel> {
        return ctx.activeEditor() as TextEditorPane<TextFileModel>;
    }

    function register(
        items: readonly ICoreCompletionItem[],
        resolve?: (id: string) => Promise<ICoreResolvedCompletion | null>,
    ): void {
        ctx.harness.container.get(LanguageFeaturesServiceDIToken).completionProvider.register("*", {
            triggerCharacters: [],
            provideCompletionItems: () => Promise.resolve({ items, isIncomplete: false }),
            ...(resolve !== undefined ? { resolveCompletionItem: resolve } : {}),
        });
    }

    async function acceptFirst(items: readonly ICoreCompletionItem[]): Promise<void> {
        register(items);
        const before = pane().getText();
        await ctx.completion.trigger();
        expect(ctx.completion.isOpen()).toBe(true);
        ctx.testApp.sendKey("Enter");
        // The snippet variables and resolve are awaited before the insert.
        await vi.waitFor(() => {
            expect(pane().getText()).not.toBe(before);
        });
    }

    function screen(): string {
        ctx.testApp.render();
        return ctx.testApp.backend.screenToString();
    }

    it("the caret lands on the first tab stop, typing fills its mirrors, Tab and Shift+Tab move, Escape leaves", async () => {
        start("fo");
        await acceptFirst([snippetItem("for", FOR_LOOP)]);
        expect(drawSelections(pane())).toBe("for ([i] = 0; [i] < n; [i]++) {\n    \n}");
        typeText(ctx.testApp, "k");
        expect(drawSelections(pane())).toBe("for (k| = 0; k| < n; k|++) {\n    \n}");
        expect(screen()).toContain("for (k = 0; k < n; k++) {");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("for (k = 0; k < [n]; k++) {\n    \n}");
        ctx.testApp.sendKey("Shift+Tab");
        expect(drawSelections(pane())).toBe("for ([k] = 0; [k] < n; [k]++) {\n    \n}");
        ctx.testApp.sendKey("Escape");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
        expect(drawSelections(pane())).toBe("for ([k] = 0; k < n; k++) {\n    \n}");
    });

    it("Tab past the last tab stop puts the caret on `$0` and ends the session", async () => {
        start("fo");
        await acceptFirst([snippetItem("for", FOR_LOOP)]);
        ctx.testApp.sendKey("Tab");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("for (i = 0; i < n; i++) {\n    |\n}");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
    });

    it("the lines of the snippet get the indentation of the caret's line", async () => {
        start("    fo");
        await acceptFirst([snippetItem("for", "for {\n\t$1\n}")]);
        expect(drawSelections(pane())).toBe("    for {\n        |\n    }");
    });

    it("keepWhitespace inserts the lines as they are", async () => {
        start("    fo");
        await acceptFirst([
            snippetItem("for", "for {\n$1\n}", {
                insertTextRules:
                    CompletionItemInsertTextRule.InsertAsSnippet | CompletionItemInsertTextRule.KeepWhitespace,
            }),
        ]);
        expect(drawSelections(pane())).toBe("    for {\n|\n}");
    });

    it("a snippet without tab stops leaves the caret on `$0`, with no session", async () => {
        start("fo");
        await acceptFirst([snippetItem("foo", "foo($0)")]);
        expect(drawSelections(pane())).toBe("foo(|)");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
    });

    it("an item without the bit goes in as text: `$1` stays", async () => {
        start("fo");
        await acceptFirst([{ label: "foo", insertText: "foo($1)" }]);
        expect(drawSelections(pane())).toBe("foo($1)|");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
    });

    it("every caret gets the snippet, its own range replaced; the tab stops are selected at each", async () => {
        // The popup opens at several carets only for simple suggestions (a choice of a snippet). Each caret's
        // `$TM_SELECTED_TEXT` reads its own empty selection, not the word another caret replaces.
        start("fo\nfo");
        pane().viewState.selections = [createCursorSelection(0, 2), createCursorSelection(1, 2)];
        await ctx.harness.container.get(CompletionServiceDIToken).showSimpleSuggestions({
            triggerCharacters: [],
            provideCompletionItems: () =>
                Promise.resolve({
                    items: [snippetItem("for", "${TM_SELECTED_TEXT:for}(${1:x})", { range: createRange(0, 0, 0, 2) })],
                    isIncomplete: false,
                }),
        });
        ctx.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(drawSelections(pane())).toBe("for([x])\nfor([x])");
        });
        typeText(ctx.testApp, "y");
        expect(pane().getText()).toBe("for(y)\nfor(y)");
    });

    it("Ctrl+Z takes back the snippet alone, not the typing before it", async () => {
        start("");
        typeText(ctx.testApp, "fo");
        await acceptFirst([snippetItem("for", "for(${1:x})")]);
        ctx.testApp.sendKey("Escape");
        ctx.testApp.sendKey("Ctrl+Z");
        expect(pane().getText()).toBe("fo");
    });

    it("an additional edit above moves the snippet's range; one Ctrl+Z takes back both", async () => {
        start("fo");
        const apply = vi.spyOn(pane(), "applyExternalEdits");
        await acceptFirst([
            snippetItem("for", "for(${1:x})", {
                additionalEdits: [{ range: createRange(0, 0, 0, 0), text: "import x;\n" }],
            }),
        ]);
        expect(drawSelections(pane())).toBe("import x;\nfor([x])");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(true);
        expect(apply.mock.calls[0][1]).toBe("Accept Completion");
        ctx.testApp.sendKey("Ctrl+Z");
        expect(pane().getText()).toBe("fo");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
    });

    it("edits from resolve go in with the snippet", async () => {
        start("fo");
        register([snippetItem("for", "for(${1:x})", { id: "1" })], () =>
            Promise.resolve({ additionalEdits: [{ range: createRange(0, 0, 0, 0), text: "import x;\n" }] }),
        );
        await ctx.completion.trigger();
        ctx.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(drawSelections(pane())).toBe("import x;\nfor([x])");
        });
    });

    it("variables resolve: the file name and the clipboard", async () => {
        start("fo");
        await ctx.harness.container.get(ClipboardDIToken).writeText("copied");
        await acceptFirst([snippetItem("for", "$TM_FILENAME $CLIPBOARD $1")]);
        expect(drawSelections(pane())).toBe("file.txt copied |");
    });

    it("$TM_SELECTED_TEXT is the editor's selection, not the typed word the item replaces", async () => {
        // Upstream `SnippetSession` resolves it from the caret's selection (`SelectionBasedVariableResolver(model,
        // selection, …)`), while the word goes through `overwriteBefore`: an empty caret gives the default.
        start("fo");
        await acceptFirst([snippetItem("for", "<b>${TM_SELECTED_TEXT:txt}</b>$0")]);
        expect(drawSelections(pane())).toBe("<b>txt</b>|");
    });

    it("the caret's selection follows an additional edit above: the line variables read the moved line", async () => {
        start("fo");
        await acceptFirst([
            snippetItem("for", "$TM_LINE_NUMBER", {
                additionalEdits: [{ range: createRange(0, 0, 0, 0), text: "import x;\n" }],
            }),
        ]);
        expect(drawSelections(pane())).toBe("import x;\n2|");
    });

    it("a snippet item accepted in a tab stop nests in the session: Tab walks it, then the outer tab stops", async () => {
        start("fo");
        await acceptFirst([snippetItem("for", "for (${1:i}; ${2:n}) {\n\t$0\n}")]);
        typeText(ctx.testApp, "ar");
        await acceptFirst([snippetItem("arr", "${1:a}[${2:0}]")]);
        expect(drawSelections(pane())).toBe("for ([a][0]; n) {\n    \n}");
        typeText(ctx.testApp, "xs");
        expect(screen()).toContain("for (xs[0]; n) {");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("for (xs[[0]]; n) {\n    \n}");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("for (xs[0]|; n) {\n    \n}");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("for (xs[0]; [n]) {\n    \n}");
        ctx.testApp.sendKey("Shift+Tab");
        expect(drawSelections(pane())).toBe("for (xs[0]|; n) {\n    \n}");
    });

    it("Ctrl+Z takes back the nested snippet: the outer session is on its tab stop again", async () => {
        start("fo");
        await acceptFirst([snippetItem("for", "for (${1:i}; ${2:n}) {\n\t$0\n}")]);
        typeText(ctx.testApp, "ar");
        await acceptFirst([snippetItem("arr", "${1:a}[${2:0}]")]);
        ctx.testApp.sendKey("Ctrl+Z");
        expect(drawSelections(pane())).toBe("for (ar|; n) {\n    \n}");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(true);
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("for (ar; [n]) {\n    \n}");
    });

    it("a choice opens its own list once the completion list has closed", async () => {
        start("fo");
        await acceptFirst([snippetItem("for", "${1|let,const|} x")]);
        await vi.waitFor(() => {
            expect(ctx.completion.isOpen()).toBe(true);
        });
        expect(ctx.completion.view.items.map((item) => item.label)).toEqual(["let", "const"]);
    });

    it("a commit character inserts the snippet, then the character is typed", async () => {
        start("fo");
        register([snippetItem("for", "for(${1:x})", { commitCharacters: [";"] })]);
        await ctx.completion.trigger();
        typeText(ctx.testApp, ";");
        expect(pane().getText()).toBe("for(;)");
    });

    it("a commit character inserts at once: the variables that need no waiting resolve, the clipboard stays empty", async () => {
        start("fo");
        await ctx.harness.container.get(ClipboardDIToken).writeText("copied");
        register([snippetItem("for", "$TM_FILENAME$CLIPBOARD$1", { commitCharacters: [";"] })]);
        await ctx.completion.trigger();
        typeText(ctx.testApp, ";");
        expect(pane().getText()).toBe("file.txt;");
    });

    it("the item's command runs after the insert", async () => {
        start("fo");
        const seen: string[] = [];
        ctx.harness.container.get(CommandRegistryDIToken).register("test.afterSnippet", () => {
            seen.push(pane().getText());
        });
        await acceptFirst([snippetItem("for", "for(${1:x})", { command: { command: "test.afterSnippet" } })]);
        await vi.waitFor(() => {
            expect(seen).toEqual(["for(x)"]);
        });
    });

    describe("editor.suggest.snippetsPreventQuickSuggestions", () => {
        async function typeInSnippet(prevent: boolean): Promise<void> {
            start("fo");
            // In the language's section: the setting is read for the editor's language.
            await ctx.harness.container
                .get(IConfigurationServiceDIToken)
                .updateValue(`[${pane().languageId}]`, { "editor.suggest.snippetsPreventQuickSuggestions": prevent });
            await ctx.harness.container
                .get(IConfigurationServiceDIToken)
                .updateValue("editor.quickSuggestionsDelay", 0);
            await acceptFirst([snippetItem("for", "for(${1:x})"), { label: "zfoobar", insertText: "zfoobar" }]);
            typeText(ctx.testApp, "z");
        }

        it("true: no quick suggestions while in a snippet", async () => {
            await typeInSnippet(true);
            await new Promise((resolve) => setTimeout(resolve, 20));
            expect(ctx.completion.isOpen()).toBe(false);
        });

        it("false by default: they open as usual", async () => {
            await typeInSnippet(false);
            await vi.waitFor(() => {
                expect(ctx.completion.isOpen()).toBe(true);
            });
        });
    });
});
