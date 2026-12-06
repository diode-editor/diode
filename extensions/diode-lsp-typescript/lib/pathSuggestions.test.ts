import { describe, expect, it } from "vitest";

import {
    type IInspectedSetting,
    type ISectionSettings,
    pathSuggestionsEnabled,
    withoutPathItems,
} from "./pathSuggestions.ts";

/** `values` by `section.key`; `inspected` — where the user set `js/ts.suggest.paths`. */
function settings(
    values: Record<string, boolean>,
    inspected: IInspectedSetting<boolean> = {},
): (section: string) => ISectionSettings {
    return (section) => ({
        inspect: <T>(key: string) =>
            (section === "js/ts" && key === "suggest.paths" ? inspected : undefined) as
                | IInspectedSetting<T>
                | undefined,
        get: (key: string): unknown => values[`${section}.${key}`],
    });
}

describe("diode-lsp-typescript — `suggest.paths`", () => {
    it("on by default", () => {
        expect(pathSuggestionsEnabled(settings({}), "javascript")).toBe(true);
    });

    it("the language's own key: `javascript.*` for JS and JSX, `typescript.*` for TS and TSX", () => {
        const values = { "javascript.suggest.paths": false, "typescript.suggest.paths": true };
        expect(pathSuggestionsEnabled(settings(values), "javascript")).toBe(false);
        expect(pathSuggestionsEnabled(settings(values), "javascriptreact")).toBe(false);
        expect(pathSuggestionsEnabled(settings(values), "typescript")).toBe(true);
        expect(pathSuggestionsEnabled(settings(values), "typescriptreact")).toBe(true);
    });

    it("a TS plugin's language (vue) reads `javascript.*`", () => {
        expect(pathSuggestionsEnabled(settings({ "javascript.suggest.paths": false }), "vue")).toBe(false);
    });

    it("no inspect result (an unknown key): the language's key decides", () => {
        const values = { "javascript.suggest.paths": false };
        const withoutInspect = (section: string): ISectionSettings => ({
            ...settings(values)(section),
            inspect: () => undefined,
        });
        expect(pathSuggestionsEnabled(withoutInspect, "javascript")).toBe(false);
    });

    it("`js/ts.suggest.paths` set anywhere wins over the language's key", () => {
        const values = { "js/ts.suggest.paths": false, "javascript.suggest.paths": true };
        expect(pathSuggestionsEnabled(settings(values, { globalValue: false }), "javascript")).toBe(false);
        expect(pathSuggestionsEnabled(settings(values, { workspaceValue: false }), "javascript")).toBe(false);
        expect(pathSuggestionsEnabled(settings(values, { workspaceFolderValue: false }), "javascript")).toBe(false);
        // Only its default: the language's key decides.
        expect(pathSuggestionsEnabled(settings(values), "javascript")).toBe(true);
    });

    it("off: files and folders go, the rest stays — in a list and in an array", () => {
        const items = [
            { label: "lib", kind: 18 },
            { label: "util", kind: 16 },
            { label: "react", kind: 8 },
            { label: "x" },
        ];
        const list = { isIncomplete: true, items: [...items] };
        expect(withoutPathItems(list)).toBe(list);
        expect(list).toEqual({ isIncomplete: true, items: [{ label: "react", kind: 8 }, { label: "x" }] });
        expect(withoutPathItems([...items])).toEqual([{ label: "react", kind: 8 }, { label: "x" }]);
        expect(withoutPathItems(null)).toBeNull();
        expect(withoutPathItems(undefined)).toBeUndefined();
    });
});
