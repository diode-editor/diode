import { afterEach, describe, expect, it } from "vitest";

import { settle } from "../../../../../TestUtils/timing.ts";
import type { ICoreCompletionItem } from "../../../../editor/common/languages/iCompletionSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import {
    createSuggestApp,
    disposeSuggestApp,
    type SuggestContext,
} from "../../../browser/workbench.suggest.testUtils.ts";

const SUGGEST_ITEMS: readonly ICoreCompletionItem[] = [{ label: "console", insertText: "console" }];

/** Longer than the zero delay of a request and its answer. */
const SETTLE_MS = 15;

describe("InlineCompletionsService — the typed text is not a prefix of the accepted popup item", () => {
    let ctx: SuggestContext;

    afterEach(() => {
        disposeSuggestApp(ctx);
    });

    async function openPopupOn(typed: string): Promise<void> {
        ctx = createSuggestApp(typed);
        ctx.harness.workbench.focusEditor();
        ctx.testApp.sendKey("Ctrl+End");
        const features = ctx.harness.container.get(LanguageFeaturesServiceDIToken);
        features.completionProvider.register("*", {
            triggerCharacters: [],
            provideCompletionItems: () => Promise.resolve({ items: SUGGEST_ITEMS, isIncomplete: false }),
        });
        // Has something to say only about the selected `console`, as the provider from #1497.
        features.inlineCompletionsProvider.register("*", {
            provideInlineCompletions: ({ selectedSuggestionInfo: selected }) =>
                Promise.resolve(
                    selected?.text === "console" ? [{ insertText: 'console.log("hi")', range: selected.range }] : [],
                ),
        });
        await ctx.harness.container.get(IConfigurationServiceDIToken).updateValue("editor.inlineSuggest.delay", 0);
        await ctx.completion.trigger();
        expect(ctx.completion.isOpen()).toBe(true);
        await settle(SETTLE_MS);
    }

    function screen(): string {
        ctx.testApp.render();
        return ctx.testApp.backend.screenToString();
    }

    it.each([
        ["a prefix", "con"],
        ["a fuzzy match", "csl"],
        ["another case", "CON"],
    ])("%s (`%s`): Enter accepts the item, the rest stays as the ghost, Tab accepts it", async (_kind, typed) => {
        await openPopupOn(typed);

        ctx.testApp.sendKey("Enter");
        await settle(SETTLE_MS);
        expect(ctx.completion.isOpen()).toBe(false);
        expect(ctx.activeEditor().getText()).toBe("console");
        expect(screen()).toContain('console.log("hi")');

        ctx.testApp.sendKey("Tab");
        expect(ctx.activeEditor().getText()).toBe('console.log("hi")');
    });
});
