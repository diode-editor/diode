import { Point } from "@tuidom/core/common/geometryPromitives";
import { afterEach, describe, expect, it, vi } from "vitest";

import { typeText } from "../../../../../TestUtils/domQueries.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import type { ICancellationToken } from "../../../../base/common/cancellation.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import {
    CompletionItemInsertTextRule,
    type ICoreCompletionItem,
} from "../../../../editor/common/languages/iCompletionSource.ts";
import {
    type ICoreInlineCompletionItem,
    type IInlineCompletionRequest,
    InlineCompletionTriggerKind,
} from "../../../../editor/common/languages/iInlineCompletionSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import {
    createSuggestApp,
    disposeSuggestApp,
    type SuggestContext,
} from "../../../browser/workbench.suggest.testUtils.ts";

import { type InlineCompletionsService, InlineCompletionsServiceDIToken } from "./inlineCompletionsService.ts";

type Answer = (request: IInlineCompletionRequest) => readonly ICoreInlineCompletionItem[];

const SUGGEST_ITEMS: readonly ICoreCompletionItem[] = [
    { label: "console", insertText: "console" },
    { label: "const", insertText: "const" },
];

const LOG = 'console.log("hi")';

/** Longer than the zero delay of a request and its answer. */
const SETTLE_MS = 15;

/** Continues the selected `console`, and only it. */
const continuesConsole: Answer = ({ selectedSuggestionInfo: selected }) =>
    selected?.text === "console" ? [{ insertText: LOG, range: selected.range }] : [];

/** Upstream `InlineCompletionsModel` with a `selectedSuggestItem`. */
describe("InlineCompletionsService — under the suggest popup", () => {
    let ctx: SuggestContext;
    let requests: IInlineCompletionRequest[];
    let tokens: ICancellationToken[];

    afterEach(() => {
        disposeSuggestApp(ctx);
    });

    /** `text` with the caret `caretLeft` characters before its end, the popup open. */
    async function start(
        text: string,
        answer: Answer,
        {
            items = SUGGEST_ITEMS,
            caretLeft = 0,
            settings = {},
            resolve,
        }: {
            items?: readonly ICoreCompletionItem[];
            caretLeft?: number;
            settings?: Readonly<Record<string, unknown>>;
            resolve?: () => Promise<null>;
        } = {},
    ): Promise<void> {
        ctx = createSuggestApp(text);
        ctx.harness.workbench.focusEditor();
        ctx.testApp.sendKey("Ctrl+End");
        for (let i = 0; i < caretLeft; i++) ctx.testApp.sendKey("ArrowLeft");
        requests = [];
        tokens = [];
        const features = ctx.harness.container.get(LanguageFeaturesServiceDIToken);
        features.completionProvider.register("*", {
            triggerCharacters: [],
            provideCompletionItems: () => Promise.resolve({ items, isIncomplete: false }),
            ...(resolve !== undefined ? { resolveCompletionItem: resolve } : {}),
        });
        features.inlineCompletionsProvider.register("*", {
            provideInlineCompletions: (request, token) => {
                requests.push(request);
                tokens.push(token);
                return Promise.resolve(answer(request));
            },
        });
        const configuration = ctx.harness.container.get(IConfigurationServiceDIToken);
        await configuration.updateValue("editor.inlineSuggest.delay", 0);
        for (const [key, value] of Object.entries(settings)) await configuration.updateValue(key, value);
        await ctx.completion.trigger();
        expect(ctx.completion.isOpen()).toBe(true);
        await settle(SETTLE_MS);
    }

    function inline(): InlineCompletionsService {
        return ctx.harness.container.get(InlineCompletionsServiceDIToken);
    }

    /** The first line of the editor as drawn. */
    function line(): string {
        ctx.testApp.render();
        const rows = ctx.testApp.backend.screenToString().split("\n");
        return rows.find((row) => /\bcon/.test(row)) ?? "";
    }

    function text(): string {
        return ctx.activeEditor().getText();
    }

    it("the provider gets the selected item, the ghost continues it in the line, the popup stays", async () => {
        await start("con", continuesConsole);
        expect(requests).toHaveLength(1);
        expect(requests[0]).toMatchObject({
            triggerKind: InlineCompletionTriggerKind.Automatic,
            character: 3,
            selectedSuggestionInfo: { range: createRange(0, 0, 0, 3), text: "console" },
        });
        expect(line()).toContain(LOG);
        // Gray after the caret: the typed `con` and the popup's text have other colors.
        const { backend } = ctx.testApp;
        const y = backend
            .screenToString()
            .split("\n")
            .findIndex((row) => row.includes(LOG));
        const x = line().indexOf(LOG);
        const colors = Array.from(LOG, (_, i) => backend.getFgAt(new Point(x + i, y)));
        expect(new Set(colors.slice(3)).size).toBe(1);
        expect(colors.slice(0, 3)).not.toContain(colors[3]);
        expect(ctx.completion.isOpen()).toBe(true);
        expect(ctx.testApp.backend.screenToString()).toContain("const ");
        expect(inline().isOpen()).toBe(true);
        expect(text()).toBe("con");
    });

    it("another item takes the ghost away at once and asks about itself; back on the first, it is back", async () => {
        await start("con", continuesConsole);
        ctx.testApp.sendKey("ArrowDown");
        expect(line()).not.toContain(".log");
        expect(inline().isOpen()).toBe(false);
        await settle(SETTLE_MS);
        expect(requests.map((request) => request.selectedSuggestionInfo?.text)).toEqual(["console", "const"]);
        ctx.testApp.sendKey("ArrowUp");
        await settle(SETTLE_MS);
        expect(requests).toHaveLength(3);
        expect(line()).toContain(LOG);
    });

    it("a new selection cancels the request in flight", async () => {
        const hangs = new Promise<never>(() => undefined);
        await start("con", () => hangs as never);
        expect(tokens[0].isCancellationRequested).toBe(false);
        ctx.testApp.sendKey("ArrowDown");
        expect(tokens[0].isCancellationRequested).toBe(true);
    });

    it("typing keeps the ghost and asks with the grown range; so does a caret moved inside the word", async () => {
        await start("con", continuesConsole);
        typeText(ctx.testApp, "s");
        expect(line()).toContain(LOG);
        await settle(SETTLE_MS);
        expect(requests.at(-1)?.selectedSuggestionInfo).toEqual({ range: createRange(0, 0, 0, 4), text: "console" });
        const before = requests.length;
        ctx.testApp.sendKey("ArrowLeft");
        expect(ctx.completion.isOpen()).toBe(true);
        await settle(SETTLE_MS);
        expect(requests).toHaveLength(before + 1);
        expect(requests.at(-1)?.selectedSuggestionInfo?.range).toEqual(createRange(0, 0, 0, 3));
    });

    it("Enter accepts the popup's item, the rest stays as the ghost, Tab accepts it and runs its command", async () => {
        const run = vi.fn();
        await start("con", (request) => continuesConsole(request).map((item) => ({ ...item, command: { run } })));
        ctx.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(text()).toBe("console");
        });
        await settle(SETTLE_MS);
        expect(ctx.completion.isOpen()).toBe(false);
        // Nothing is asked: the answer without the item would take the suggestion away.
        expect(requests).toHaveLength(1);
        expect(line()).toContain(LOG);
        expect(run).not.toHaveBeenCalled();
        ctx.testApp.sendKey("Tab");
        expect(text()).toBe(LOG);
        await settle(SETTLE_MS);
        expect(run).toHaveBeenCalledTimes(1);
    });

    it("Tab under the popup accepts the popup's item, not the ghost", async () => {
        await start("con", continuesConsole);
        ctx.testApp.sendKey("Tab");
        await vi.waitFor(() => {
            expect(text()).toBe("console");
        });
        expect(line()).toContain(LOG);
    });

    it("an accepted item the suggestion continues drops the request in flight and the pending one", async () => {
        const both: Answer = ({ selectedSuggestionInfo: selected }) =>
            selected === undefined ? [] : [{ insertText: "constant", range: selected.range }];
        await start("con", both, {
            items: [
                { label: "cons", insertText: "cons" },
                { label: "const", insertText: "const" },
            ],
        });
        ctx.testApp.sendKey("ArrowDown");
        ctx.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(text()).toBe("const");
        });
        await settle(SETTLE_MS);
        expect(requests).toHaveLength(1);
        expect(line()).toContain("constant");
    });

    it("an accepted item the suggestion does not continue drops it and asks about the new text", async () => {
        await start("con", continuesConsole);
        ctx.testApp.sendKey("ArrowDown");
        ctx.testApp.sendKey("Enter");
        expect(inline().isOpen()).toBe(false);
        await vi.waitFor(() => {
            expect(text()).toBe("const");
        });
        await settle(SETTLE_MS);
        expect(requests.at(-1)).toMatchObject({ character: 5, selectedSuggestionInfo: undefined });
        expect(inline().isOpen()).toBe(false);
    });

    it("while the accepted item waits for its resolve, a late answer about it does not take the ghost away", async () => {
        const late = Promise.withResolvers<readonly ICoreInlineCompletionItem[]>();
        const resolved = Promise.withResolvers<null>();
        const answer = ({ selectedSuggestionInfo: selected }: IInlineCompletionRequest): unknown =>
            selected?.text === "cons" ? [{ insertText: "constant", range: selected.range }] : late.promise;
        await start("con", answer as Answer, {
            items: [
                { id: "1", label: "cons", insertText: "cons" },
                { id: "2", label: "const", insertText: "const" },
            ],
            resolve: () => resolved.promise,
        });
        ctx.testApp.sendKey("ArrowDown");
        await settle(SETTLE_MS);
        expect(requests).toHaveLength(2);
        ctx.testApp.sendKey("Enter");
        late.resolve([]);
        await settle(SETTLE_MS);
        expect(text()).toBe("con");
        expect(line()).toContain("constant");
        resolved.resolve(null);
        await settle(SETTLE_MS);
        expect(text()).toBe("const");
        expect(line()).toContain("constant");
        expect(requests).toHaveLength(2);
    });

    it("while the accepted item waits for its resolve, a suggestion that does not continue it is gone", async () => {
        const resolved = Promise.withResolvers<null>();
        await start("con", () => [{ insertText: "fetti" }], {
            items: [{ id: "1", label: "console", insertText: "console" }],
            resolve: () => resolved.promise,
        });
        ctx.testApp.sendKey("Enter");
        expect(text()).toBe("con");
        expect(inline().isOpen()).toBe(false);
        resolved.resolve(null);
        await settle(SETTLE_MS);
        expect(text()).toBe("console");
    });

    it("Escape closes the popup only: the ghost stays until the answer without the item", async () => {
        await start("con", continuesConsole);
        ctx.testApp.sendKey("Escape");
        expect(ctx.completion.isOpen()).toBe(false);
        expect(line()).toContain(LOG);
        await settle(SETTLE_MS);
        expect(requests).toHaveLength(2);
        expect(requests[1].selectedSuggestionInfo).toBeUndefined();
        expect(line()).not.toContain(".log");
    });

    it("a suggestion that does not continue the item is hidden, and shown once the popup is dismissed", async () => {
        await start("con", () => [{ insertText: "fetti" }]);
        expect(line()).not.toContain("confetti");
        expect(inline().isOpen()).toBe(false);
        inline().acceptCurrent();
        expect(text()).toBe("con");
        ctx.testApp.sendKey("Escape");
        expect(line()).toContain("confetti");
    });

    it("typed text the suggestion does not start with hides it, and Escape drops it", async () => {
        await start("csl", continuesConsole);
        expect(requests).toHaveLength(1);
        expect(ctx.testApp.backend.screenToString()).not.toContain(".log");
        expect(inline().isOpen()).toBe(false);
        inline().acceptCurrent();
        expect(text()).toBe("csl");
        ctx.testApp.sendKey("Escape");
        expect(inline().isOpen()).toBe(false);
        await settle(SETTLE_MS);
        expect(requests.at(-1)?.selectedSuggestionInfo).toBeUndefined();
    });

    it("a suggestion that is typed out already is not a ghost, though it continues the item", async () => {
        await start("console", ({ selectedSuggestionInfo: selected }) => [
            { insertText: "console", range: selected?.range },
        ]);
        expect(requests).toHaveLength(1);
        expect(inline().isOpen()).toBe(false);
    });

    it("of several suggestions the one that continues the item is shown", async () => {
        await start("con", () => [{ insertText: "fetti" }, { insertText: "sole.log" }]);
        expect(line()).toContain("console.log");
    });

    it("the suggestion covers the item's range: a shorter one is hidden, a longer one is not", async () => {
        const range = createRange(0, 0, 0, 7);
        const items = [{ label: "console", insertText: "console", range: { insert: range, replace: range } }];
        let end = 3;
        const answer: Answer = () => [{ insertText: "console.log", range: createRange(0, 0, 0, end) }];
        await start("conzzzz tail", answer, { items, caretLeft: 9 });
        expect(inline().isOpen()).toBe(false);
        end = 8;
        await inline().trigger();
        expect(inline().isOpen()).toBe(true);
    });

    it("the text both edits share with the line does not count: a suggestion for the whole line continues the item", async () => {
        await start("a con", () => [{ insertText: "a console.log", range: createRange(0, 0, 0, 5) }], {
            items: [{ label: "console", insertText: "console", range: createRange(0, 2, 0, 5) }],
        });
        expect(inline().isOpen()).toBe(true);
    });

    it.each(["sole.log", "console.log"])(
        "an item that also replaces the typed text is not continued by a suggestion that only appends `%s`",
        async (insertText) => {
            await start("Con", () => [{ insertText }]);
            expect(inline().isOpen()).toBe(false);
        },
    );

    it("the text right of the item's range does not count, though the suggestion has the same", async () => {
        const range = createRange(0, 0, 0, 3);
        await start("console", () => [{ insertText: "console.log", range }], {
            items: [{ label: "console", insertText: "console", range: { insert: range, replace: range } }],
            caretLeft: 4,
        });
        expect(inline().isOpen()).toBe(true);
    });

    it("the manual mode asks by hand only, with the item; its request survives a new selection", async () => {
        await start("con", continuesConsole, { settings: { "editor.inlineSuggest.enabled": false } });
        expect(requests).toHaveLength(0);
        const triggered = inline().trigger();
        ctx.testApp.sendKey("ArrowDown");
        ctx.testApp.sendKey("ArrowUp");
        await triggered;
        expect(requests).toHaveLength(1);
        expect(line()).toContain(LOG);
    });

    it("an accepted snippet with a tab stop hides the suggestion for its session", async () => {
        await start(
            "con",
            ({ selectedSuggestionInfo: selected }) =>
                selected === undefined ? [] : [{ insertText: "conf = 1;", range: selected.range }],
            {
                items: [
                    {
                        label: "conf",
                        insertText: "conf$1 = $0",
                        insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
                    },
                ],
            },
        );
        expect(requests[0].selectedSuggestionInfo?.text).toBe("conf = ");
        expect(line()).toContain("conf = 1;");
        ctx.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(text()).toBe("conf = ");
        });
        await settle(SETTLE_MS);
        expect(inline().isOpen()).toBe(false);
        expect(requests).toHaveLength(1);
    });

    it("an accepted snippet with a tab stop at its end hides the suggestion, though it still fits the text", async () => {
        await start(
            "con",
            ({ selectedSuggestionInfo: selected }) =>
                selected === undefined ? [] : [{ insertText: "conf = 1;", range: selected.range }],
            {
                items: [
                    {
                        label: "conf",
                        insertText: "conf$1",
                        insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
                    },
                ],
            },
        );
        expect(line()).toContain("conf = 1;");
        ctx.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(text()).toBe("conf");
        });
        expect(inline().isOpen()).toBe(false);
        expect(line()).not.toContain("= 1;");
    });

    it("an accepted snippet that ends at the caret keeps the ghost, one with the caret inside does not", async () => {
        const rest: Answer = ({ selectedSuggestionInfo: selected }) =>
            selected === undefined ? [] : [{ insertText: "conf().x", range: selected.range }];
        const snippet = (insertText: string): { items: ICoreCompletionItem[] } => ({
            items: [{ label: "conf", insertText, insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet }],
        });
        await start("con", rest, snippet("conf()$0"));
        ctx.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(text()).toBe("conf()");
        });
        expect(line()).toContain("conf().x");
        disposeSuggestApp(ctx);
        await start("con", rest, snippet("conf($0)"));
        expect(line()).toContain("conf().x");
        ctx.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(text()).toBe("conf()");
        });
        expect(line()).not.toContain(").x");
    });
});
