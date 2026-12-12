import { afterEach, describe, expect, it } from "vitest";

import type { ICoreCompletionItem } from "../../editor/common/languages/iCompletionSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../editor/common/services/languageFeatures.ts";

import type { SuggestContext } from "./workbench.suggest.testUtils.ts";
import { createSuggestApp, disposeSuggestApp } from "./workbench.suggest.testUtils.ts";

/** Pyrefly's `os.` members: no range, `sortText` is `0.9999.<label>`. */
const OS_MEMBERS: ICoreCompletionItem[] = ["PathLike", "path", "O_PATH", "fspath", "pardir", "pathsep", "spawnl"].map(
    (label) => ({ label, insertText: label, sortText: `0.9999.${label}` }),
);

describe("Workbench — the suggest popup filters and orders like VS Code's CompletionModel", () => {
    let ctx: SuggestContext;

    afterEach(() => {
        disposeSuggestApp(ctx);
    });

    async function openAtEnd(text: string): Promise<void> {
        ctx = createSuggestApp(text);
        ctx.harness.container.get(LanguageFeaturesServiceDIToken).completionProvider.register("*", {
            triggerCharacters: [],
            provideCompletionItems: () => Promise.resolve({ items: OS_MEMBERS, isIncomplete: false }),
        });
        ctx.testApp.sendKey("Ctrl+End");
        await ctx.completion.trigger();
    }

    /** The popup's rows in the frame, top to bottom. */
    function rows(): string[] {
        ctx.testApp.render();
        const screen = ctx.testApp.backend.screenToString();
        return OS_MEMBERS.map((item) => item.label)
            .map((label) => ({
                label,
                y: screen.split("\n").findIndex((row) => new RegExp(`\\b${label}\\b`).test(row)),
            }))
            .filter(({ y }) => y >= 0)
            .sort((a, b) => a.y - b.y)
            .map(({ label }) => label);
    }

    it("`os.pa`: word-start matches first, lower-case above PathLike, O_PATH last, no mid-word fspath or spawnl", async () => {
        await openAtEnd("os.pa");
        expect(ctx.completion.view.items.map((item) => item.label)).toEqual([
            "pardir",
            "path",
            "pathsep",
            "PathLike",
            "O_PATH",
        ]);
        expect(ctx.completion.view.getSelectedItem()?.label).toBe("pardir");
        expect(rows()).toEqual(["pardir", "path", "pathsep", "PathLike", "O_PATH"]);
    });

    it("`os.PA`: the typed case lifts PathLike above path", async () => {
        await openAtEnd("os.PA");
        expect(ctx.completion.view.items.map((item) => item.label)).toEqual([
            "PathLike",
            "pardir",
            "path",
            "pathsep",
            "O_PATH",
        ]);
    });

    it("typing on narrows the open list", async () => {
        await openAtEnd("os.pa");
        ctx.testApp.sendKey("t");
        expect(ctx.completion.view.items.map((item) => item.label)).toEqual(["path", "pathsep", "PathLike", "O_PATH"]);
    });
});
