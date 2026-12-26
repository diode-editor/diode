import { TUIMouseEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import { afterEach, describe, expect, it, vi } from "vitest";

import { typeText } from "../../../../../TestUtils/domQueries.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import {
    CompletionItemInsertTextRule,
    type ICoreCompletionItem,
} from "../../../../editor/common/languages/iCompletionSource.ts";
import type { ISelectedSuggestionInfo } from "../../../../editor/common/languages/iInlineCompletionSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import {
    createSuggestApp,
    disposeSuggestApp,
    type SuggestContext,
} from "../../../browser/workbench.suggest.testUtils.ts";

import { type CompletionService, CompletionServiceDIToken } from "./completionService.ts";

const ITEMS: readonly ICoreCompletionItem[] = [
    { label: "console", insertText: "console" },
    { label: "const", insertText: "const " },
    { label: "continue", insertText: "continue;" },
];

/** Upstream `SuggestWidgetAdaptor`: what the ghost text learns about the popup. */
describe("CompletionService — the selected item", () => {
    let ctx: SuggestContext;
    let service: CompletionService;
    let changes: (ISelectedSuggestionInfo | undefined)[];
    let closes: (ISelectedSuggestionInfo | undefined)[];

    afterEach(() => {
        disposeSuggestApp(ctx);
    });

    /** `text` with the caret `caretLeft` characters before its end. */
    function start(text: string, items = ITEMS, { caretLeft = 0, isIncomplete = false } = {}): void {
        ctx = createSuggestApp(text);
        ctx.harness.workbench.focusEditor();
        ctx.testApp.sendKey("Ctrl+End");
        for (let i = 0; i < caretLeft; i++) ctx.testApp.sendKey("ArrowLeft");
        ctx.harness.container.get(LanguageFeaturesServiceDIToken).completionProvider.register("*", {
            triggerCharacters: [],
            provideCompletionItems: () => Promise.resolve({ items, isIncomplete }),
        });
        service = ctx.harness.container.get(CompletionServiceDIToken);
        changes = [];
        closes = [];
        service.onDidChangeSelectedItem(() => changes.push(service.selectedItem));
        service.onDidClose((accepted) => closes.push(accepted));
    }

    it("opening the popup selects an item, a repeated request of the same list changes nothing", async () => {
        start("con");
        expect(service.selectedItem).toBeUndefined();
        await service.trigger();
        expect(changes).toEqual([{ range: createRange(0, 0, 0, 3), text: "console" }]);
        await service.trigger();
        expect(changes).toHaveLength(1);
    });

    it("the arrows and the pages change it, a move past the end does not", async () => {
        start("con");
        await service.trigger();
        ctx.testApp.sendKey("ArrowDown");
        ctx.testApp.sendKey("ArrowUp");
        ctx.testApp.sendKey("PageDown");
        ctx.testApp.sendKey("PageDown");
        ctx.testApp.sendKey("PageUp");
        expect(changes.map((item) => item?.text)).toEqual(["console", "const ", "console", "continue;", "console"]);
    });

    it("the mouse over another row changes it", async () => {
        start("con");
        await service.trigger();
        ctx.testApp.render();
        const view = ctx.component.view;
        const { x, y } = view.globalPosition;
        view.dispatchEvent(
            new TUIMouseEvent("mousemove", {
                button: "none",
                screenX: x + 3,
                screenY: y + 2,
                localX: 3,
                localY: 2,
            }),
        );
        expect(service.selectedItem?.text).toBe("const ");
        expect(changes).toHaveLength(2);
    });

    it("typing grows the range and selects among what is left", async () => {
        start("con");
        await service.trigger();
        typeText(ctx.testApp, "s");
        expect(changes.at(-1)).toEqual({ range: createRange(0, 0, 0, 4), text: "console" });
        typeText(ctx.testApp, "t");
        expect(changes.slice(2)).toEqual([{ range: createRange(0, 0, 0, 5), text: "const " }]);
    });

    it("an incomplete list asked again reports only the item of the new list", async () => {
        start("con", ITEMS, { isIncomplete: true });
        await service.trigger();
        typeText(ctx.testApp, "s");
        const settled = changes.length;
        await settle(20);
        expect(service.isOpen()).toBe(true);
        expect(changes).toHaveLength(settled);
    });

    it("dismissing the popup drops it: no change, the close carries no item", async () => {
        start("con");
        await service.trigger();
        ctx.testApp.sendKey("Escape");
        expect(service.selectedItem).toBeUndefined();
        expect(changes).toHaveLength(1);
        expect(closes).toEqual([undefined]);
        // The closed list still has its items.
        service.selectNext();
        expect(service.selectedItem).toBeUndefined();
    });

    it("accepting closes the popup with the item", async () => {
        start("con");
        await service.trigger();
        ctx.testApp.sendKey("Enter");
        expect(closes).toEqual([{ range: createRange(0, 0, 0, 3), text: "console" }]);
    });

    it("the range follows `editor.suggest.insertMode`, the alternative accept closes with the other one", async () => {
        const range = { insert: createRange(0, 0, 0, 3), replace: createRange(0, 0, 0, 7) };
        start("consolx", [{ label: "console", insertText: "console", range }], { caretLeft: 4 });
        await service.trigger();
        expect(service.selectedItem?.range).toEqual(range.insert);
        ctx.testApp.sendKey("Shift+Enter");
        expect(closes.map((item) => item?.range)).toEqual([range.replace]);
        await ctx.harness.container
            .get(IConfigurationServiceDIToken)
            .updateValue("editor.suggest.insertMode", "replace");
        await vi.waitFor(() => {
            expect(ctx.activeEditor().getText()).toBe("console");
        });
    });

    it("a snippet item is its text without the placeholder syntax, indented as it goes in", async () => {
        start("  fo", [
            {
                label: "for",
                insertText: "for (${1:i}) {\n\t$0\n}$TM_FILENAME",
                insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
            },
        ]);
        await service.trigger();
        expect(service.selectedItem).toEqual({ range: createRange(0, 2, 0, 4), text: "for (i) {\n    \n  }" });
    });
});
