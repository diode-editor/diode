import { afterEach, describe, expect, it, vi } from "vitest";

import { makeLogger } from "../../../../../TestUtils/configurationLayersFixture.ts";
import { typeText } from "../../../../../TestUtils/domQueries.ts";
import { drawSelections } from "../../../../../TestUtils/snippetPane.ts";
import type {
    CompletionItemProvider,
    ICoreCompletionItem,
} from "../../../../editor/common/languages/iCompletionSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { SnippetController2 } from "../../../../editor/contrib/snippet/browser/snippetController2.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import {
    createSuggestApp,
    disposeSuggestApp,
    type SuggestContext,
} from "../../../browser/workbench.suggest.testUtils.ts";
import type { TextFileModel } from "../../../services/textfile/common/textFileModel.ts";
import { CompletionServiceDIToken } from "../../suggest/browser/completionService.ts";

import { SnippetsServiceDIToken } from "./snippetsService.ts";

const SNIPPETS = JSON.stringify({
    "For Loop": {
        prefix: "for",
        body: ["for (${1:i} = 0; $1 < ${2:n}; $1++) {", "\t$0", "}"],
        description: "For Loop",
    },
    "Region Start": { prefix: "#region", body: "#region $0", description: "Folding Region Start" },
});

const EXTENSION: IExtension = {
    id: "test.snippets",
    location: "ext/",
    isBuiltin: true,
    manifest: {
        name: "snippets",
        displayName: "Test Snippets",
        publisher: "test",
        version: "1.0.0",
        engines: { vscode: "*" },
        contributes: { snippets: [{ language: "plaintext", path: "./snippets/plain.code-snippets" }] },
    },
};

/** The items of the open popup, top down. */
function labels(ctx: SuggestContext): string[] {
    return ctx.completion.view.items.map((item) => item.label);
}

describe("SnippetsService — extension snippets in the suggest widget", () => {
    let ctx: SuggestContext;

    afterEach(() => {
        disposeSuggestApp(ctx);
    });

    /** `text` with the caret at the end; the test extension's snippets are registered. */
    function start(text: string): void {
        ctx = createSuggestApp(text);
        ctx.harness.container
            .get(SnippetsServiceDIToken)
            .registerExtensionSnippets([EXTENSION], () => Promise.resolve(SNIPPETS), makeLogger());
        ctx.harness.workbench.focusEditor();
        ctx.testApp.sendKey("Ctrl+End");
    }

    function screen(): string {
        ctx.testApp.render();
        return ctx.testApp.backend.screenToString();
    }

    function registerServer(items: readonly ICoreCompletionItem[]): void {
        ctx.harness.container.get(LanguageFeaturesServiceDIToken).completionProvider.register("*", {
            triggerCharacters: [],
            provideCompletionItems: () => Promise.resolve({ items, isIncomplete: false }),
        });
    }

    async function setting(key: string, value: unknown): Promise<void> {
        await ctx.harness.container.get(IConfigurationServiceDIToken).updateValue(key, value);
    }

    it("Ctrl+Space on `fo` shows the snippet with its description; Enter inserts it with tab stops", async () => {
        start("fo");
        await ctx.completion.trigger();
        expect(ctx.completion.isOpen()).toBe(true);
        expect(screen()).toMatch(/for\s+For Loop/);

        ctx.testApp.sendKey("Enter");
        const pane = ctx.activeEditor() as TextEditorPane<TextFileModel>;
        await vi.waitFor(() => {
            expect(SnippetController2.get(pane).isInSnippet).toBe(true);
        });
        expect(drawSelections(pane)).toBe("for ([i] = 0; [i] < n; [i]++) {\n    \n}");
    });

    it("typing a word opens the popup with the snippet by itself (quick suggestions)", async () => {
        start("");
        await setting("editor.quickSuggestionsDelay", 0);
        typeText(ctx.testApp, "fo");
        await vi.waitFor(() => {
            expect(ctx.completion.isOpen()).toBe(true);
        });
        expect(labels(ctx)).toEqual(["for"]);
    });

    it("a prefix with a non-word character: `#reg` → `#region`, the `#` is replaced", async () => {
        start("x\n#reg");
        await ctx.completion.trigger();
        expect(labels(ctx)).toContain("#region");
        ctx.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(ctx.activeEditor().getText()).toBe("x\n#region ");
        });
    });

    it("a replaced snippets provider's handle, disposed, leaves the new provider in place; the new one's removes it", async () => {
        start("fo");
        const completion = ctx.harness.container.get(CompletionServiceDIToken);
        const provider = (label: string): CompletionItemProvider => ({
            triggerCharacters: [],
            provideCompletionItems: () =>
                Promise.resolve({ items: [{ label, kind: 14, insertText: label }], isIncomplete: false }),
        });
        const first = completion.setSnippetSuggestSupport(provider("fofirst"));
        const second = completion.setSnippetSuggestSupport(provider("fosecond"));
        first.dispose();
        await ctx.completion.trigger();
        expect(labels(ctx)).toEqual(["fosecond"]);

        ctx.testApp.sendKey("Escape");
        second.dispose();
        await ctx.completion.trigger();
        expect(ctx.completion.isOpen()).toBe(false);
    });

    it("the snippets come with the buffer words, not instead of them", async () => {
        start("format\nfo");
        await ctx.completion.trigger();
        expect(labels(ctx).sort()).toEqual(["for", "format"]);
    });

    it("the details panel shows the body as it is inserted", async () => {
        // Buffer words make the list tall enough for the panel: it is no higher than the list.
        start("fob\nfoc\nfod\nfoe\nfo");
        await ctx.completion.trigger();
        const completion = ctx.harness.container.get(CompletionServiceDIToken);
        while (ctx.completion.view.getSelectedItem()?.label !== "for") completion.selectNext();
        await ctx.harness.commands.execute("toggleSuggestionDetails");
        await vi.waitFor(() => {
            expect(screen()).toContain("for (i = 0; i < n; i++) {");
        });
    });

    it.each([
        ["editor.snippetSuggestions", "none"],
        ["editor.suggest.showSnippets", false],
        ["[plaintext]", { "editor.snippetSuggestions": "none" }],
        ["[plaintext]", { "editor.suggest.showSnippets": false }],
    ])("%s: %s hides every snippet item, a language server's too", async (key, value) => {
        start("fo");
        registerServer([
            { label: "forEach", insertText: "forEach" },
            { label: "fori", insertText: "for", kind: 14 },
        ]);
        await setting(key, value);
        await ctx.completion.trigger();
        expect(labels(ctx)).toEqual(["forEach"]);
    });

    it("with snippets hidden and no other source the popup stays closed", async () => {
        start("fo");
        await setting("editor.snippetSuggestions", "none");
        await ctx.completion.trigger();
        expect(ctx.completion.isOpen()).toBe(false);
    });

    it("`top` puts snippet items above the rest, `bottom` below, `inline` sorts them with the rest", async () => {
        start("fo");
        registerServer([
            { label: "forEach", insertText: "forEach", sortText: "a" },
            { label: "x_for", insertText: "x_for", sortText: "b" },
        ]);
        await ctx.completion.trigger();
        // `x_for` matches at a later word start and scores lower, so it is last; the `z-` sort text puts the
        // snippet after `forEach`.
        expect(labels(ctx)).toEqual(["forEach", "for", "x_for"]);

        await setting("editor.snippetSuggestions", "top");
        await ctx.completion.trigger();
        expect(labels(ctx)).toEqual(["for", "forEach", "x_for"]);

        await setting("editor.snippetSuggestions", "bottom");
        await ctx.completion.trigger();
        expect(labels(ctx)).toEqual(["forEach", "x_for", "for"]);
    });

    it("a trigger character asks only the providers declaring it — not the snippets", async () => {
        start("fo");
        ctx.harness.container.get(LanguageFeaturesServiceDIToken).completionProvider.register("*", {
            // After whitespace every snippet would match: asked, they would be in the list.
            triggerCharacters: [" "],
            provideCompletionItems: () =>
                Promise.resolve({ items: [{ label: "length", insertText: "length" }], isIncomplete: false }),
        });
        await ctx.harness.container.get(SnippetsServiceDIToken).getSnippets("plaintext", "/x");
        typeText(ctx.testApp, " ");
        await vi.waitFor(() => {
            expect(ctx.completion.isOpen()).toBe(true);
        });
        expect(labels(ctx)).toEqual(["length"]);
    });
});
