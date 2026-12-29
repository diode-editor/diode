import { describe, expect, it } from "vitest";

import {
    parseWireLanguageProviderRegistration,
    parseWireLanguageProviderUnregistration,
    parseWireWorkspaceSymbolProviderRegistration,
} from "./hostWireParsers.ts";

describe("hostWireParsers — parseWireLanguageProviderRegistration", () => {
    it("a valid registration passes as is", () => {
        const raw = {
            handle: 3,
            kind: "hover",
            selector: [
                { language: "typescript", scheme: "file", exclusive: true },
                { pattern: "**/*.json", notebookType: "jupyter" },
                { pattern: { base: "/w", pattern: "*.md" } },
            ],
        };
        expect(parseWireLanguageProviderRegistration(raw)).toStrictEqual(raw);
    });

    it("hasResolve: only a true one is kept", () => {
        const base = { handle: 1, kind: "documentLink", selector: [] };
        expect(parseWireLanguageProviderRegistration({ ...base, hasResolve: true })).toEqual({
            ...base,
            hasResolve: true,
        });
        expect(parseWireLanguageProviderRegistration({ ...base, hasResolve: false })).toEqual(base);
        expect(parseWireLanguageProviderRegistration({ ...base, hasResolve: "yes" })).toEqual(base);
    });

    it.each(["copyMimeTypes", "pasteMimeTypes", "providedPasteEditKinds"])(
        "%s: non-empty strings only; a non-array leaves no field",
        (key) => {
            const base = { handle: 1, kind: "documentPasteEdit", selector: [] };
            expect(
                parseWireLanguageProviderRegistration({ ...base, [key]: ["text/plain", "", 7, "image/*"] }),
            ).toStrictEqual({ ...base, [key]: ["text/plain", "image/*"] });
            expect(parseWireLanguageProviderRegistration({ ...base, [key]: "text/plain" })).toStrictEqual(base);
        },
    );

    it("supportRanges: only a true one is kept", () => {
        const base = { handle: 1, kind: "rangeFormatting", selector: [] };
        expect(parseWireLanguageProviderRegistration({ ...base, supportRanges: true })).toStrictEqual({
            ...base,
            supportRanges: true,
        });
        expect(parseWireLanguageProviderRegistration({ ...base, supportRanges: false })).toStrictEqual(base);
        expect(parseWireLanguageProviderRegistration({ ...base, supportRanges: "yes" })).toStrictEqual(base);
    });

    it("trigger characters: non-empty strings only; a non-array leaves no field", () => {
        const parsed = parseWireLanguageProviderRegistration({
            handle: 1,
            kind: "signatureHelp",
            selector: [],
            triggerCharacters: ["(", "", 7, ","],
            retriggerCharacters: ")",
        });
        expect(parsed).toEqual({ handle: 1, kind: "signatureHelp", selector: [], triggerCharacters: ["(", ","] });
        expect(
            parseWireLanguageProviderRegistration({
                handle: 1,
                kind: "signatureHelp",
                selector: [],
                retriggerCharacters: [")"],
            }),
        ).toEqual({ handle: 1, kind: "signatureHelp", selector: [], retriggerCharacters: [")"] });
    });

    it("code action kinds: non-empty strings only", () => {
        expect(
            parseWireLanguageProviderRegistration({
                handle: 2,
                kind: "codeActions",
                selector: [],
                providedCodeActionKinds: ["quickfix", "", 3, "source.organizeImports"],
            }),
        ).toStrictEqual({
            handle: 2,
            kind: "codeActions",
            selector: [],
            providedCodeActionKinds: ["quickfix", "source.organizeImports"],
        });
    });

    it("a foreign envelope shape gives null", () => {
        expect(parseWireLanguageProviderRegistration(null)).toBeNull();
        expect(parseWireLanguageProviderRegistration(undefined)).toBeNull();
        expect(parseWireLanguageProviderRegistration("hover")).toBeNull();
        expect(parseWireLanguageProviderRegistration({ handle: "1", kind: "hover", selector: [] })).toBeNull();
        expect(parseWireLanguageProviderRegistration({ handle: 1.5, kind: "hover", selector: [] })).toBeNull();
        expect(parseWireLanguageProviderRegistration({ handle: 1, kind: "teleport", selector: [] })).toBeNull();
        expect(parseWireLanguageProviderRegistration({ handle: 1, kind: "hover", selector: "ts" })).toBeNull();
    });

    it("filters: non-objects are dropped, so are fields of a foreign type, the rest stays", () => {
        const parsed = parseWireLanguageProviderRegistration({
            handle: 0,
            kind: "hover",
            selector: [
                null,
                "typescript",
                { language: 1, scheme: "file", notebookType: false, exclusive: "yes" },
                { pattern: { base: "/w" } },
                { pattern: { base: 1, pattern: "*.md" } },
                { pattern: 7 },
                { pattern: null },
            ],
        });
        expect(parsed?.selector).toStrictEqual([{ scheme: "file" }, {}, {}, {}, {}]);
    });
});

describe("hostWireParsers — parseWireLanguageProviderUnregistration", () => {
    it("takes an integer handle, anything else gives null", () => {
        expect(parseWireLanguageProviderUnregistration({ handle: 0 })).toStrictEqual({ handle: 0 });
        expect(parseWireLanguageProviderUnregistration({ handle: "0" })).toBeNull();
        expect(parseWireLanguageProviderUnregistration({})).toBeNull();
        expect(parseWireLanguageProviderUnregistration(null)).toBeNull();
        expect(parseWireLanguageProviderUnregistration(5)).toBeNull();
        expect(parseWireLanguageProviderUnregistration(undefined)).toBeNull();
    });
});

describe("hostWireParsers — semantic tokens registration", () => {
    it("legend: positional non-strings become empty strings, a non-array becomes an empty list", () => {
        expect(
            parseWireLanguageProviderRegistration({
                handle: 4,
                kind: "semanticTokens",
                selector: [],
                legend: { tokenTypes: ["class", 7, "variable"], tokenModifiers: "declaration" },
                hasOnDidChange: true,
            }),
        ).toStrictEqual({
            handle: 4,
            kind: "semanticTokens",
            selector: [],
            legend: { tokenTypes: ["class", "", "variable"], tokenModifiers: [] },
            hasOnDidChange: true,
        });
    });

    it("extensionId passes only as a string", () => {
        const registration = { handle: 6, kind: "formatting", selector: [] };
        expect(parseWireLanguageProviderRegistration({ ...registration, extensionId: "acme.fmt" })).toStrictEqual({
            ...registration,
            extensionId: "acme.fmt",
        });
        expect(parseWireLanguageProviderRegistration({ ...registration, extensionId: 7 })).toStrictEqual(registration);
    });

    it("a non-object legend leaves no field; hasOnDidChange only on true", () => {
        for (const legend of [null, "x", 3, undefined]) {
            expect(
                parseWireLanguageProviderRegistration({
                    handle: 5,
                    kind: "rangeSemanticTokens",
                    selector: [],
                    legend,
                    hasOnDidChange: "yes",
                }),
            ).toStrictEqual({ handle: 5, kind: "rangeSemanticTokens", selector: [] });
        }
    });
});

describe("hostWireParsers — parseWireWorkspaceSymbolProviderRegistration", () => {
    it("takes the handle and whether it resolves, nothing else", () => {
        expect(parseWireWorkspaceSymbolProviderRegistration({ handle: 2, supportsResolve: true, x: 1 })).toStrictEqual({
            handle: 2,
            supportsResolve: true,
        });
    });

    it.each([
        ["null", null],
        ["undefined", undefined],
        ["a handle of the wrong type", { handle: "1", supportsResolve: true }],
        ["no flag", { handle: 1 }],
        ["a flag of the wrong type", { handle: 1, supportsResolve: "yes" }],
    ])("%s is rejected", (_name, raw) => {
        expect(parseWireWorkspaceSymbolProviderRegistration(raw)).toBeNull();
    });
});
