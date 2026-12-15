import { describe, expect, it } from "vitest";

import { snippetsAsJsonc } from "./snippetsAsJsonc.ts";

describe("snippetsAsJsonc", () => {
    it("a snippets document opens on the server as jsonc, the rest of the item as it is", () => {
        const params = {
            textDocument: { uri: "file:///a.code-snippets", languageId: "snippets", version: 1, text: "" },
        };

        expect(snippetsAsJsonc(params)).toEqual({ textDocument: { ...params.textDocument, languageId: "jsonc" } });
        expect(params.textDocument.languageId).toBe("snippets");
    });

    it("json and jsonc documents and other params pass through untouched", () => {
        const json = { textDocument: { uri: "file:///a.json", languageId: "json" } };
        const other = { settings: {} };

        expect(snippetsAsJsonc(json)).toBe(json);
        expect(snippetsAsJsonc(other)).toBe(other);
        expect(snippetsAsJsonc(undefined)).toBeUndefined();
    });
});
