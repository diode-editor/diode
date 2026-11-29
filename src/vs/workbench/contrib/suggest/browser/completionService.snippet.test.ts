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
        await ctx.completion.trigger();
        expect(ctx.completion.isOpen()).toBe(true);
        ctx.testApp.sendKey("Enter");
        // The clipboard and resolve are awaited before the insert.
        await vi.waitFor(() => {
            expect(pane().getText()).not.toBe(textBefore);
        });
    }

    let textBefore = "";
    function screen(): string {
        ctx.testApp.render();
        return ctx.testApp.backend.screenToString();
    }

    it("the caret lands on the first tab stop, typing fills its mirrors, Tab and Shift+Tab move, Escape leaves", async () => {
        start("fo");
        textBefore = pane().getText();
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
        textBefore = pane().getText();
        await acceptFirst([snippetItem("for", FOR_LOOP)]);
        ctx.testApp.sendKey("Tab");
        ctx.testApp.sendKey("Tab");
        expect(drawSelections(pane())).toBe("for (i = 0; i < n; i++) {\n    |\n}");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
    });

    it("the lines of the snippet get the indentation of the caret's line", async () => {
        start("    fo");
        textBefore = pane().getText();
        await acceptFirst([snippetItem("for", "for {\n\t$1\n}")]);
        expect(drawSelections(pane())).toBe("    for {\n        |\n    }");
    });

    it("keepWhitespace inserts the lines as they are", async () => {
        start("    fo");
        textBefore = pane().getText();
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
        textBefore = pane().getText();
        await acceptFirst([snippetItem("foo", "foo($0)")]);
        expect(drawSelections(pane())).toBe("foo(|)");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
    });

    it("an item without the bit goes in as text: `$1` stays", async () => {
        start("fo");
        textBefore = pane().getText();
        await acceptFirst([{ label: "foo", insertText: "foo($1)" }]);
        expect(drawSelections(pane())).toBe("foo($1)|");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
    });

    it("every caret gets the snippet, its own range replaced; the tab stops are selected at each", async () => {
        // The popup opens at several carets only for simple suggestions (a choice of a snippet).
        start("fo\nfo");
        pane().viewState.selections = [createCursorSelection(0, 2), createCursorSelection(1, 2)];
        await ctx.harness.container.get(CompletionServiceDIToken).showSimpleSuggestions({
            triggerCharacters: [],
            provideCompletionItems: () =>
                Promise.resolve({
                    items: [snippetItem("for", "for(${1:x})", { range: createRange(0, 0, 0, 2) })],
                    isIncomplete: false,
                }),
        });
        ctx.testApp.sendKey("Enter");
        expect(drawSelections(pane())).toBe("for([x])\nfor([x])");
        typeText(ctx.testApp, "y");
        expect(pane().getText()).toBe("for(y)\nfor(y)");
    });

    it("one Ctrl+Z takes back the snippet together with the item's additional edits", async () => {
        start("\nfo");
        textBefore = pane().getText();
        await acceptFirst([
            snippetItem("for", "for(${1:x})", {
                additionalEdits: [{ range: createRange(0, 0, 0, 0), text: "import x;" }],
            }),
        ]);
        // The import moved nothing on its line; the ranges follow it anyway.
        expect(drawSelections(pane())).toBe("import x;\nfor([x])");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(true);
        ctx.testApp.sendKey("Ctrl+Z");
        expect(pane().getText()).toBe("\nfo");
        expect(SnippetController2.get(pane()).isInSnippet).toBe(false);
    });

    it("an additional edit that adds a line above moves the snippet's range with it", async () => {
        start("fo");
        textBefore = pane().getText();
        await acceptFirst([
            snippetItem("for", "for(${1:x})", {
                additionalEdits: [{ range: createRange(0, 0, 0, 0), text: "import x;\n" }],
            }),
        ]);
        expect(drawSelections(pane())).toBe("import x;\nfor([x])");
    });

    it("edits from resolve go in with the snippet", async () => {
        start("fo");
        textBefore = pane().getText();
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
        textBefore = pane().getText();
        await acceptFirst([snippetItem("for", "$TM_FILENAME $CLIPBOARD $1")]);
        expect(drawSelections(pane())).toBe("file.txt copied |");
    });

    it("a choice opens its own list once the completion list has closed", async () => {
        start("fo");
        textBefore = pane().getText();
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

    it("the item's command runs after the insert", async () => {
        start("fo");
        const seen: string[] = [];
        ctx.harness.container.get(CommandRegistryDIToken).register("test.afterSnippet", () => {
            seen.push(pane().getText());
        });
        textBefore = pane().getText();
        await acceptFirst([snippetItem("for", "for(${1:x})", { command: { command: "test.afterSnippet" } })]);
        await vi.waitFor(() => {
            expect(seen).toEqual(["for(x)"]);
        });
    });

    describe("editor.suggest.snippetsPreventQuickSuggestions", () => {
        async function typeInSnippet(prevent: boolean): Promise<void> {
            start("fo");
            await ctx.harness.container
                .get(IConfigurationServiceDIToken)
                .updateValue("editor.suggest.snippetsPreventQuickSuggestions", prevent);
            await ctx.harness.container
                .get(IConfigurationServiceDIToken)
                .updateValue("editor.quickSuggestionsDelay", 0);
            textBefore = pane().getText();
            await acceptFirst([snippetItem("for", "for(${1:x})"), { label: "foobar", insertText: "foobar" }]);
            typeText(ctx.testApp, "f");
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
