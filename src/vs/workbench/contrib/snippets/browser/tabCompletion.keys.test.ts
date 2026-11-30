import { afterEach, describe, expect, it, vi } from "vitest";

import { makeLogger } from "../../../../../TestUtils/configurationLayersFixture.ts";
import { typeText } from "../../../../../TestUtils/domQueries.ts";
import { drawSelections } from "../../../../../TestUtils/snippetPane.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { createCursorSelection, createSelection } from "../../../../editor/common/core/iSelection.ts";
import type { ICoreCompletionItem } from "../../../../editor/common/languages/iCompletionSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { SnippetController2 } from "../../../../editor/contrib/snippet/browser/snippetController2.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { ContextKeyServiceDIToken } from "../../../../platform/contextkey/common/contextKeyService.ts";
import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import {
    createSuggestApp,
    disposeSuggestApp,
    type SuggestContext,
} from "../../../browser/workbench.suggest.testUtils.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import type { TextFileModel } from "../../../services/textfile/common/textFileModel.ts";
import { InlineCompletionsServiceDIToken } from "../../inlineCompletions/browser/inlineCompletionsService.ts";
import { CompletionServiceDIToken } from "../../suggest/browser/completionService.ts";

import { SnippetsServiceDIToken } from "./snippetsService.ts";

const SNIPPETS = JSON.stringify({
    "For Loop": { prefix: "for", body: "for (${1:i} = 0; $1 < ${2:n}; $1++) {}", description: "For Loop" },
    "For Of": { prefix: "forof", body: "for (const ${1:x} of ${2:xs}) {}" },
    "For Of Again": { prefix: "forof", body: "for (const ${1:y} of ${2:ys}) {}" },
    "Region Start": { prefix: "#region", body: "#region $0" },
    "Two Lines": { prefix: "k\nk", body: "two lines" },
    Hundred: { prefix: "v".repeat(100), body: "hundred" },
    "Hundred And One": { prefix: "w".repeat(101), body: "too long" },
});

const EXTENSION: IExtension = {
    id: "test.snippets",
    location: "ext/",
    isBuiltin: true,
    manifest: {
        name: "snippets",
        publisher: "test",
        version: "1.0.0",
        engines: { vscode: "*" },
        contributes: { snippets: [{ language: "plaintext", path: "./snippets/plain.code-snippets" }] },
    },
};

/** `editor.tabCompletion` in the whole workbench: the Tab bindings, their weights and the keys behind them. */
describe("Tab completion — the keyboard", () => {
    let ctx: SuggestContext;

    afterEach(() => {
        disposeSuggestApp(ctx);
    });

    /** `text` with the caret at the end, the snippets read, `editor.tabCompletion` set to `mode`. */
    async function start(text: string, mode: "on" | "off" | "onlySnippets"): Promise<void> {
        ctx = createSuggestApp(text);
        const snippets = ctx.harness.container.get(SnippetsServiceDIToken);
        snippets.registerExtensionSnippets([EXTENSION], () => Promise.resolve(SNIPPETS), makeLogger());
        await snippets.getSnippets("plaintext", "/x");
        await setting("editor.tabCompletion", mode);
        ctx.harness.workbench.focusEditor();
        ctx.testApp.sendKey("Ctrl+End");
    }

    async function setting(key: string, value: unknown): Promise<void> {
        await ctx.harness.container.get(IConfigurationServiceDIToken).updateValue(key, value);
    }

    function pane(): TextEditorPane<TextFileModel> {
        return ctx.activeEditor() as TextEditorPane<TextFileModel>;
    }

    function text(): string {
        return pane().viewState.document.getText();
    }

    function registerServer(items: readonly ICoreCompletionItem[]): void {
        ctx.harness.container.get(LanguageFeaturesServiceDIToken).completionProvider.register("*", {
            triggerCharacters: [],
            provideCompletionItems: () => Promise.resolve({ items, isIncomplete: false }),
        });
    }

    /** Tab, then a turn of the event loop: an insertion through the providers is asynchronous. */
    async function tab(): Promise<void> {
        ctx.testApp.sendKey("Tab");
        await settle(0);
    }

    describe("onlySnippets", () => {
        it("`for` + Tab expands the snippet into a session, no popup; the next Tab goes to the next tab stop", async () => {
            await start("for", "onlySnippets");
            await tab();
            await vi.waitFor(() => {
                expect(drawSelections(pane())).toBe("for ([i] = 0; [i] < n; [i]++) {}");
            });
            expect(ctx.completion.isOpen()).toBe(false);

            ctx.testApp.sendKey("Tab");
            expect(drawSelections(pane())).toBe("for (i = 0; i < [n]; i++) {}");
        });

        it("`fo` + Tab indents: no snippet has exactly that prefix", async () => {
            await start("fo", "onlySnippets");
            await tab();
            expect(text()).toBe("fo  ");
            expect(ctx.completion.isOpen()).toBe(false);
        });

        it("the prefix only has to end the text back to whitespace: `x.for` keeps `x.`", async () => {
            await start("x.for", "onlySnippets");
            await tab();
            await vi.waitFor(() => {
                expect(text()).toBe("x.for (i = 0; i < n; i++) {}");
            });
        });

        it("a prefix with a non-word character: `#region` + Tab expands", async () => {
            await start("#region", "onlySnippets");
            await tab();
            await vi.waitFor(() => {
                expect(drawSelections(pane())).toBe("#region |");
            });
        });

        it("two snippets with the prefix: Tab shows the popup with just the two; Enter inserts the selected", async () => {
            await start("format\nforof", "onlySnippets");
            await tab();
            await vi.waitFor(() => {
                expect(ctx.completion.isOpen()).toBe(true);
            });
            expect(ctx.completion.view.items.map((item) => item.detail)).toEqual(["For Of", "For Of Again"]);
            ctx.testApp.sendKey("Ctrl+Space");
            await vi.waitFor(() => {
                expect(ctx.component.details.linesFor(60).join(" ")).toContain("for (const x of xs) {}");
            });
            ctx.testApp.sendKey("Enter");
            await vi.waitFor(() => {
                expect(drawSelections(pane())).toBe("format\nfor (const [x] of xs) {}");
            });
        });

        it("two snippets: typing a word past the prefix freezes the popup, a non-word character closes it", async () => {
            // Upstream `showSimpleSuggestions` is a manual request (`auto: false`), and `_refilterCompletionItems`
            // freezes a manual popup whose filter leaves nothing while the caret is on a word — as Ctrl+Space does
            // here (`completionService.test.ts`, "keeps the last non-empty list"). Off a word it cancels.
            await start("format\nforof", "onlySnippets");
            await tab();
            await vi.waitFor(() => {
                expect(ctx.completion.isOpen()).toBe(true);
            });
            typeText(ctx.testApp, "zq");
            await settle(0);
            expect(text()).toBe("format\nforofzq");
            expect(ctx.completion.isOpen()).toBe(true);
            expect(ctx.completion.view.items).toHaveLength(2);
            typeText(ctx.testApp, "|");
            await settle(0);
            expect(ctx.completion.isOpen()).toBe(false);
            ctx.testApp.sendKey("Enter");
            await settle(0);
            expect(text()).toBe("format\nforofzq|\n");
        });

        it.each([
            ["left to right", createSelection(0, 0, 0, 3)],
            ["right to left", createSelection(0, 3, 0, 0)],
        ])("a selection equal to the prefix (%s) is replaced by the snippet", async (_, selection) => {
            await start("for x", "onlySnippets");
            pane().viewState.selections = [selection];
            await tab();
            await vi.waitFor(() => {
                expect(text()).toBe("for (i = 0; i < n; i++) {} x");
            });
        });

        it("a selection over two lines is not a prefix, even one that equals it: Tab indents", async () => {
            await start("k\nk", "onlySnippets");
            pane().viewState.selections = [createSelection(0, 0, 1, 1)];
            await tab();
            expect(text()).toBe("    k\n    k");
        });

        it("a selection of 100 characters is a prefix, one of 101 is not", async () => {
            await start(`x ${"v".repeat(100)}\ny ${"w".repeat(101)}`, "onlySnippets");
            // Tab replaces a part of a line with the indent.
            pane().viewState.selections = [createSelection(1, 2, 1, 103)];
            await tab();
            expect(text()).toBe(`x ${"v".repeat(100)}\ny   `);
            // The caret at 102 is out of view: inserting the one snippet needs no popup anchor.
            pane().viewState.selections = [createSelection(0, 2, 0, 102)];
            await tab();
            await vi.waitFor(() => {
                expect(text()).toBe("x hundred\ny   ");
            });
        });

        it("after whitespace Tab indents", async () => {
            await start("for ", "onlySnippets");
            await tab();
            expect(text()).toBe("for     ");
        });

        it("before the snippet files are read Tab indents; the read starts, and the next Tab expands", async () => {
            ctx = createSuggestApp("for");
            ctx.harness.container
                .get(SnippetsServiceDIToken)
                .registerExtensionSnippets([EXTENSION], () => Promise.resolve(SNIPPETS), makeLogger());
            await setting("editor.tabCompletion", "onlySnippets");
            ctx.harness.workbench.focusEditor();
            ctx.testApp.sendKey("Ctrl+End");
            await tab();
            expect(text()).toBe("for ");
            ctx.testApp.sendKey("Backspace");
            await tab();
            await vi.waitFor(() => {
                expect(text()).toBe("for (i = 0; i < n; i++) {}");
            });
        });

        it("in a session Tab goes through the tab stops, a prefix typed into one is not expanded", async () => {
            await start("", "onlySnippets");
            SnippetController2.get(pane()).apply([{ range: createRange(0, 0, 0, 0), template: "${1:a} $2" }], {});
            typeText(ctx.testApp, "for");
            await tab();
            expect(drawSelections(pane())).toBe("for |");
        });

        it("Tab of a visible inline suggestion takes it first", async () => {
            await start("for", "onlySnippets");
            ctx.harness.container.get(LanguageFeaturesServiceDIToken).inlineCompletionsProvider.register("*", {
                provideInlineCompletions: () =>
                    Promise.resolve([{ insertText: "for each", range: createRange(0, 0, 0, 3) }]),
            });
            const inline = ctx.harness.container.get(InlineCompletionsServiceDIToken);
            await inline.trigger();
            expect(inline.isOpen()).toBe(true);
            await tab();
            expect(text()).toBe("for each");
        });

        it("a language override turns it on for that language only", async () => {
            await start("for", "off");
            await setting("[plaintext]", { "editor.tabCompletion": "onlySnippets" });
            await tab();
            await vi.waitFor(() => {
                expect(text()).toBe("for (i = 0; i < n; i++) {}");
            });
        });
    });

    it.each([
        ["onlySnippets", "hasSnippetCompletions", "for"],
        ["on", "atEndOfWord", "fo"],
    ] as const)("%s: %s holds only while the editor has focus", async (mode, key, content) => {
        await start(content, mode);
        const keys = ctx.harness.container.get(ContextKeyServiceDIToken);
        ctx.testApp.sendKey("End");
        expect(keys.get(key)).toBe(true);
        const editors = ctx.harness.container.get(EditorServiceDIToken);
        const noEditor = vi.spyOn(editors, "getActiveEditor").mockReturnValue(null);
        ctx.testApp.sendKey("End");
        expect(keys.get(key)).toBe(false);
        noEditor.mockRestore();
        await ctx.harness.commands.execute("workbench.view.explorer");
        ctx.testApp.sendKey("ArrowDown");
        expect(keys.get(key)).toBe(false);
    });

    it("off (the default): `for` + Tab indents", async () => {
        await start("for", "off");
        await tab();
        expect(text()).toBe("for ");
    });

    describe("on", () => {
        it("Tab at the end of a word inserts the best suggestion without the popup", async () => {
            await start("fo", "on");
            registerServer([{ label: "foobar", insertText: "foobar" }]);
            await tab();
            await vi.waitFor(() => {
                expect(text()).toBe("foobar");
            });
            expect(ctx.completion.isOpen()).toBe(false);
        });

        it("a language override turns it on for that language", async () => {
            await start("fo", "off");
            await setting("[plaintext]", { "editor.tabCompletion": "on" });
            registerServer([{ label: "foobar", insertText: "foobar" }]);
            await tab();
            await vi.waitFor(() => {
                expect(text()).toBe("foobar");
            });
        });

        it("a snippet is the best suggestion too: `for` + Tab expands it", async () => {
            await start("for", "on");
            await tab();
            await vi.waitFor(() => {
                expect(drawSelections(pane())).toBe("for ([i] = 0; [i] < n; [i]++) {}");
            });
        });

        it("no suggestions: Tab indents", async () => {
            await start("zq", "on");
            await tab();
            await vi.waitFor(() => {
                expect(text()).toBe("zq  ");
            });
        });

        it("suggestions, but none for the word: Tab indents", async () => {
            await start("abc", "on");
            registerServer([{ label: "zzz", insertText: "zzz" }]);
            await tab();
            await vi.waitFor(() => {
                expect(text()).toBe("abc ");
            });
            expect(ctx.completion.isOpen()).toBe(false);
        });

        it("the caret moved while the providers were asked: no indent", async () => {
            await start("abc", "on");
            let answer: (items: ICoreCompletionItem[]) => void = () => undefined;
            ctx.harness.container.get(LanguageFeaturesServiceDIToken).completionProvider.register("*", {
                triggerCharacters: [],
                provideCompletionItems: () =>
                    new Promise((resolve) => {
                        answer = (items) => {
                            resolve({ items, isIncomplete: false });
                        };
                    }),
            });
            ctx.testApp.sendKey("Tab");
            ctx.testApp.sendKey("ArrowLeft");
            answer([]);
            await settle(0);
            expect(text()).toBe("abc");
        });

        it("the best suggestion already typed out: Tab indents", async () => {
            await start("foobar", "on");
            registerServer([{ label: "foobar", insertText: "foobar" }]);
            await tab();
            await vi.waitFor(() => {
                expect(text()).toBe("foobar  ");
            });
        });

        it("a suggestion already typed out but with additional edits is still accepted", async () => {
            await start("foobar", "on");
            registerServer([
                {
                    label: "foobar",
                    insertText: "foobar",
                    additionalEdits: [{ range: createRange(0, 0, 0, 0), text: "import x;\n" }],
                },
            ]);
            await tab();
            await vi.waitFor(() => {
                expect(text()).toBe("import x;\nfoobar");
            });
        });

        it("a selection over two lines: not at the end of a word, Tab indents the lines", async () => {
            await start("fo\nfo", "on");
            const acceptBest = vi.spyOn(ctx.harness.container.get(CompletionServiceDIToken), "acceptBest");
            pane().viewState.selections = [createSelection(0, 2, 1, 2)];
            await tab();
            expect(text()).toBe("    fo\n    fo");
            expect(acceptBest).not.toHaveBeenCalled();
        });

        it("after whitespace: no word, Tab indents", async () => {
            await start("fo ", "on");
            await tab();
            expect(text()).toBe("fo  ");
        });

        it("not at the end of a word: Tab indents, nothing is asked", async () => {
            await start("fo ", "on");
            const provide = vi.fn(() => Promise.resolve({ items: [], isIncomplete: false }));
            ctx.harness.container
                .get(LanguageFeaturesServiceDIToken)
                .completionProvider.register("*", { triggerCharacters: [], provideCompletionItems: provide });
            pane().viewState.selections = [createCursorSelection(0, 1)];
            await tab();
            expect(text()).toBe("f   o ");
            expect(provide).not.toHaveBeenCalled();
        });

        it("Tab of a visible inline suggestion takes it first", async () => {
            await start("fo", "on");
            registerServer([{ label: "foobar", insertText: "foobar" }]);
            ctx.harness.container.get(LanguageFeaturesServiceDIToken).inlineCompletionsProvider.register("*", {
                provideInlineCompletions: () =>
                    Promise.resolve([{ insertText: "fo each", range: createRange(0, 0, 0, 2) }]),
            });
            const inline = ctx.harness.container.get(InlineCompletionsServiceDIToken);
            await inline.trigger();
            expect(inline.isOpen()).toBe(true);
            await tab();
            expect(text()).toBe("fo each");
        });
    });
});
