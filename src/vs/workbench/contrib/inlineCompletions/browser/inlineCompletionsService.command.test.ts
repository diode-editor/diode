import { afterEach, describe, expect, it, vi } from "vitest";

import { typeText } from "../../../../../TestUtils/domQueries.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { createCursorSelection } from "../../../../editor/common/core/iSelection.ts";
import { createTextEdit } from "../../../../editor/common/core/iTextEdit.ts";
import type { ICoreInlineCompletionItem } from "../../../../editor/common/languages/iInlineCompletionSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { ClipboardDIToken } from "../../../../platform/clipboard/common/iClipboard.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import {
    createSuggestApp,
    disposeSuggestApp,
    type SuggestContext,
} from "../../../browser/workbench.suggest.testUtils.ts";

import { type InlineCompletionsService, InlineCompletionsServiceDIToken } from "./inlineCompletionsService.ts";

/** Upstream `inlineCompletionsModel.accept`: the edit, then `completion.command`. */
describe("InlineCompletionsService — the command of an item", () => {
    let ctx: SuggestContext;
    /** The text of the editor at each run of the command. */
    let runs: string[];
    /** Answers handed out and not disposed yet. */
    let live: Set<readonly ICoreInlineCompletionItem[]>;
    let answers: number;

    afterEach(() => {
        disposeSuggestApp(ctx);
    });

    /** `he` with the caret at the end; every request is answered with a new list of `item()`. */
    async function start(item: () => ICoreInlineCompletionItem, gate?: () => Promise<undefined>): Promise<void> {
        ctx = createSuggestApp("he");
        ctx.harness.workbench.focusEditor();
        ctx.testApp.sendKey("Ctrl+End");
        runs = [];
        live = new Set();
        answers = 0;
        ctx.harness.container.get(LanguageFeaturesServiceDIToken).inlineCompletionsProvider.register("*", {
            provideInlineCompletions: async () => {
                await gate?.();
                const list = [item()];
                live.add(list);
                answers++;
                return list;
            },
            disposeInlineCompletions: (items) => {
                expect(live.delete(items)).toBe(true);
            },
        });
        await ctx.harness.container.get(IConfigurationServiceDIToken).updateValue("editor.inlineSuggest.delay", 0);
    }

    const command = {
        run: () => {
            // The provider still holds the answer the command is in.
            expect(live.size).toBe(1);
            runs.push(ctx.activeEditor().getText());
        },
    };
    const hello = (): ICoreInlineCompletionItem => ({
        insertText: "hello()",
        range: createRange(0, 0, 0, 2),
        command,
    });

    function inline(): InlineCompletionsService {
        return ctx.harness.container.get(InlineCompletionsServiceDIToken);
    }

    async function showGhost(): Promise<void> {
        await inline().trigger();
        expect(inline().isOpen()).toBe(true);
        expect(live.size).toBe(1);
    }

    /** The command runs a microtask after the edit. */
    async function accept(): Promise<void> {
        ctx.testApp.sendKey("Tab");
        await Promise.resolve();
    }

    it("[api:InlineCompletionItem.command] Tab: the edit first, then the command once; the answer is released", async () => {
        await start(hello);
        await showGhost();
        await accept();
        expect(runs).toEqual(["hello()"]);
        expect(live.size).toBe(0);
        inline().acceptCurrent();
        await Promise.resolve();
        expect(runs).toEqual(["hello()"]);
    });

    it("a snippet item runs its command after the snippet is in", async () => {
        await start(() => ({ ...hello(), insertText: "hello(${1:x})", isSnippet: true }));
        await showGhost();
        await accept();
        expect(runs).toEqual(["hello(x)"]);
        expect(live.size).toBe(0);
    });

    it("a snippet that waits for the clipboard holds the command back until it is in", async () => {
        await start(() => ({ ...hello(), insertText: "hello($CLIPBOARD)", isSnippet: true }));
        await ctx.harness.container.get(ClipboardDIToken).writeText("hi");
        await showGhost();
        await accept();
        expect(runs).toEqual([]);
        expect(live.size).toBe(1);
        await vi.waitFor(() => {
            expect(runs).toEqual(["hello(hi)"]);
        });
        expect(live.size).toBe(0);
    });

    it("typing along the ghost keeps the command", async () => {
        await start(hello);
        await showGhost();
        typeText(ctx.testApp, "l");
        expect(live.size).toBe(1);
        await accept();
        expect(runs).toEqual(["hello()"]);
        expect(live.size).toBe(0);
    });

    it.each([
        [
            "Escape",
            () => {
                ctx.testApp.sendKey("Escape");
            },
        ],
        [
            "the caret moves away",
            () => {
                ctx.testApp.sendKey("Home");
            },
        ],
        [
            "the editor closes",
            () => {
                ctx.testApp.sendKey("Ctrl+W");
            },
        ],
    ])("%s: no command, the answer is released", async (_name, dismiss) => {
        await start(hello);
        await showGhost();
        dismiss();
        await Promise.resolve();
        expect(inline().isOpen()).toBe(false);
        expect(live.size).toBe(0);
        expect(runs).toEqual([]);
    });

    it("every new answer releases the one before it, without its command", async () => {
        await start(hello);
        await showGhost();
        const [first] = live;
        await showGhost();
        await showGhost();
        expect(answers).toBe(3);
        expect(live.has(first)).toBe(false);
        expect(runs).toEqual([]);
        await accept();
        expect(runs).toEqual(["hello()"]);
        expect(live.size).toBe(0);
    });

    it("an answer that is not shown is released at once", async () => {
        await start(() => ({ ...hello(), insertText: "other()" }));
        await inline().trigger();
        expect(inline().isOpen()).toBe(false);
        expect(answers).toBe(1);
        expect(live.size).toBe(0);
    });

    it("an answer to a cancelled request is released", async () => {
        const gate = Promise.withResolvers<undefined>();
        await start(hello, () => gate.promise);

        const cancelled = inline().trigger();
        inline().hide();
        gate.resolve(undefined);
        await cancelled;
        expect(answers).toBe(1);
        expect(live.size).toBe(0);
        expect(inline().isOpen()).toBe(false);
    });

    it("an answer to the text before an edit elsewhere in the document is released, not shown", async () => {
        const gate = Promise.withResolvers<undefined>();
        await start(hello, () => gate.promise);

        const pending = inline().trigger();
        // Below the caret: it does not move.
        const { document } = ctx.activeEditor().viewState;
        const end = document.getLineContent(0).length;
        ctx.activeEditor().applyExternalEdits([createTextEdit(createRange(0, end, 0, end), "\nbelow")], "test", () => [
            createCursorSelection(0, end),
        ]);
        expect(ctx.activeEditor().viewState.selections[0].active).toEqual({ line: 0, character: 2 });
        gate.resolve(undefined);
        await pending;
        expect(answers).toBe(1);
        expect(inline().isOpen()).toBe(false);
        expect(live.size).toBe(0);
    });

    it("an item without a command is accepted as before and released", async () => {
        await start(() => ({ insertText: "hello()", range: createRange(0, 0, 0, 2) }));
        await showGhost();
        await accept();
        expect(ctx.activeEditor().getText()).toBe("hello()");
        expect(runs).toEqual([]);
        expect(live.size).toBe(0);
    });
});
