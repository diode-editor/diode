import { describe, expect, it } from "vitest";

import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { DocumentRegistry } from "./extHostDocuments.ts";
import { acceptWordDefinitions, createSetLanguageConfiguration } from "./extHostLanguageConfiguration.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import type { IVscodeHostContext } from "./vscodeHostContext.ts";
import { buildVscodeNamespace } from "./vscodeNamespace.ts";
import { IndentAction, Position, Range, SyntaxTokenType, Uri } from "./vscodeTypes.ts";

function setup() {
    const stub = makeStubRpc();
    const registry = new DocumentRegistry();
    const setLanguageConfiguration = createSetLanguageConfiguration({
        rpc: stub.rpc,
        registry,
    } as unknown as IVscodeHostContext);
    const sent = () => stub.notifies.filter((n) => n.method.startsWith("languages."));
    return { stub, registry, setLanguageConfiguration, sent };
}

describe("languages.setLanguageConfiguration", () => {
    it("exists in the namespace and returns a Disposable", () => {
        const stub = makeStubRpc();
        const { namespace } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk());
        const disposable = namespace.languages.setLanguageConfiguration("go", { wordPattern: /\w+/g });
        expect(() => {
            disposable.dispose();
        }).not.toThrow();
    });

    it("wordPattern goes to the host with its flags; without one the layer has no such section", () => {
        const { setLanguageConfiguration, sent } = setup();
        setLanguageConfiguration("go", { wordPattern: /[a-z]+/i });
        setLanguageConfiguration("go", { comments: { lineComment: "//" } });
        const [withPattern, without] = sent() as { params: { configuration: Record<string, unknown> } }[];
        expect(withPattern.params.configuration).toEqual({ wordPattern: { pattern: "[a-z]+", flags: "i" } });
        expect(without.params.configuration).not.toHaveProperty("wordPattern");
    });

    it("[api:AutoClosingPair.notIn] [api:SyntaxTokenType.RegEx] [api:SyntaxTokenType.Other] sections the core supports go to the host as a layer in configuration file format", () => {
        const { setLanguageConfiguration, sent } = setup();
        setLanguageConfiguration("go", {
            comments: { lineComment: "//", blockComment: ["/*", "*/"] },
            brackets: [
                ["{", "}"],
                ["(", ")"],
            ],
            autoClosingPairs: [
                { open: "{", close: "}" },
                {
                    open: '"',
                    close: '"',
                    notIn: [
                        SyntaxTokenType.String,
                        SyntaxTokenType.Comment,
                        SyntaxTokenType.RegEx,
                        SyntaxTokenType.Other,
                    ],
                },
            ],
            indentationRules: { increaseIndentPattern: /{$/, decreaseIndentPattern: /^}/ },
            onEnterRules: [{ beforeText: /^\/\//, action: { indentAction: IndentAction.None, appendText: "// " } }],
        });
        expect(sent()).toEqual([
            {
                method: "languages.setLanguageConfiguration",
                params: {
                    handle: 0,
                    languageId: "go",
                    configuration: {
                        comments: { lineComment: "//", blockComment: ["/*", "*/"] },
                        brackets: [
                            ["{", "}"],
                            ["(", ")"],
                        ],
                        autoClosingPairs: [
                            { open: "{", close: "}" },
                            { open: '"', close: '"', notIn: ["string", "comment", "regex", "other"] },
                        ],
                        onEnterRules: [
                            {
                                beforeText: { pattern: "^\\/\\/", flags: "" },
                                action: { indent: "none", appendText: "// " },
                            },
                        ],
                        indentationRules: {
                            increaseIndentPattern: { pattern: "{$", flags: "" },
                            decreaseIndentPattern: { pattern: "^}", flags: "" },
                        },
                    },
                },
            },
        ]);
    });

    it.each([
        [IndentAction.None, "none"],
        [IndentAction.Indent, "indent"],
        [IndentAction.IndentOutdent, "indentOutdent"],
        [IndentAction.Outdent, "outdent"],
    ])("[api:languages.setLanguageConfiguration] onEnterRules: indent action %i goes as %s", (indentAction, indent) => {
        const { setLanguageConfiguration, sent } = setup();
        setLanguageConfiguration("go", {
            onEnterRules: [
                {
                    beforeText: /a/i,
                    afterText: /b/,
                    previousLineText: /c/g,
                    action: { indentAction, removeText: 2 },
                },
            ],
        });
        // toStrictEqual: an unset field is not sent at all.
        expect(sent().map((n) => (n.params as { configuration: unknown }).configuration)).toStrictEqual([
            {
                onEnterRules: [
                    {
                        beforeText: { pattern: "a", flags: "i" },
                        afterText: { pattern: "b", flags: "" },
                        previousLineText: { pattern: "c", flags: "g" },
                        action: { indent, removeText: 2 },
                    },
                ],
            },
        ]);
    });

    it("[api:languages.setLanguageConfiguration] onEnterRules: an unset field of a rule is not sent", () => {
        const { setLanguageConfiguration, sent } = setup();
        setLanguageConfiguration("go", {
            onEnterRules: [{ beforeText: /a/, action: { indentAction: IndentAction.None } }],
        });
        expect(sent().map((n) => (n.params as { configuration: unknown }).configuration)).toStrictEqual([
            { onEnterRules: [{ beforeText: { pattern: "a", flags: "" }, action: { indent: "none" } }] },
        ]);
    });

    it("[api:LanguageConfiguration.indentationRules] every pattern goes with its flags, an unset one is not sent", () => {
        const { setLanguageConfiguration, sent } = setup();
        const required = { increaseIndentPattern: /a/i, decreaseIndentPattern: /b/ };
        setLanguageConfiguration("go", { indentationRules: required });
        setLanguageConfiguration("go", {
            indentationRules: { ...required, indentNextLinePattern: /c/g, unIndentedLinePattern: /d/ },
        });
        const wire = {
            increaseIndentPattern: { pattern: "a", flags: "i" },
            decreaseIndentPattern: { pattern: "b", flags: "" },
        };
        expect(sent().map((n) => (n.params as { configuration: unknown }).configuration)).toStrictEqual([
            { indentationRules: wire },
            {
                indentationRules: {
                    ...wire,
                    indentNextLinePattern: { pattern: "c", flags: "g" },
                    unIndentedLinePattern: { pattern: "d", flags: "" },
                },
            },
        ]);
    });

    it("[api:LineCommentRule.noIndent] [api:LineCommentRule.comment] a line comment rule is sent as is; an empty configuration is an empty layer", () => {
        const { setLanguageConfiguration, sent } = setup();
        setLanguageConfiguration("go", { comments: { lineComment: { comment: "#", noIndent: true } } });
        setLanguageConfiguration("go", {});
        // toStrictEqual: an unset section is not sent even as an `undefined` field, or it would wipe the file's section.
        expect(sent().map((n) => (n.params as { configuration: unknown }).configuration)).toStrictEqual([
            { comments: { lineComment: { comment: "#", noIndent: true } } },
            {},
        ]);
    });

    it("dispose removes the layer by its handle; each call gets its own handle", () => {
        const { setLanguageConfiguration, sent } = setup();
        const first = setLanguageConfiguration("go", {});
        setLanguageConfiguration("go.mod", {});
        first.dispose();
        expect(sent().map((n) => [n.method, (n.params as { handle: number }).handle])).toEqual([
            ["languages.setLanguageConfiguration", 0],
            ["languages.setLanguageConfiguration", 1],
            ["languages.unsetLanguageConfiguration", 0],
        ]);
    });

    it("wordPattern becomes the language word definition for documents; dispose leaves it to the host's push (as upstream)", () => {
        const { registry, setLanguageConfiguration } = setup();
        const doc = registry.upsertFull({ uri: Uri.file("/a.go").toString(), languageId: "go", text: "foo.bar-baz" });
        const other = registry.upsertFull({
            uri: Uri.file("/a.txt").toString(),
            languageId: "plaintext",
            text: "foo.bar-baz",
        });
        expect(doc.getWordRangeAtPosition(new Position(0, 5))).toEqual(new Range(0, 4, 0, 7));

        const disposable = setLanguageConfiguration("go", { wordPattern: /[\w.-]+/g });
        expect(doc.getWordRangeAtPosition(new Position(0, 5))).toEqual(new Range(0, 0, 0, 11));
        expect(other.getWordRangeAtPosition(new Position(0, 5))).toEqual(new Range(0, 4, 0, 7));
        expect(doc.getWordRangeAtPosition(new Position(0, 5), /[a-z]+/)).toEqual(new Range(0, 4, 0, 7));

        disposable.dispose();
        expect(doc.getWordRangeAtPosition(new Position(0, 5))).toEqual(new Range(0, 0, 0, 11));

        setLanguageConfiguration("go", {});
        expect(doc.getWordRangeAtPosition(new Position(0, 5))).toEqual(new Range(0, 4, 0, 7));
    });

    it("a wordPattern matching the empty string throws as upstream; nothing goes to the host", () => {
        const { setLanguageConfiguration, sent } = setup();
        expect(() => setLanguageConfiguration("go", { wordPattern: /\w*/g })).toThrow(
            "Invalid language configuration: wordPattern '/\\w*/g' is not allowed to match the empty string.",
        );
        expect(sent()).toEqual([]);
    });
});

describe("languages.setWordDefinitions", () => {
    const at = new Position(0, 6);
    const open = (registry: DocumentRegistry, languageId: string) =>
        registry.upsertFull({ uri: Uri.file(`/a.${languageId}`).toString(), languageId, text: "font-size: 1px" });

    it("[api:LanguageConfiguration.wordPattern] [api:TextDocument.getWordRangeAtPosition] the pushed word is the one of the language's documents", () => {
        const { stub, registry } = setup();
        acceptWordDefinitions({ rpc: stub.rpc, registry });
        const css = open(registry, "css");
        const other = open(registry, "plaintext");
        expect(css.getWordRangeAtPosition(at)).toEqual(new Range(0, 5, 0, 9));

        stub.fire("languages.setWordDefinitions", {
            definitions: [
                { languageId: "css", pattern: "[A-Z-]+", flags: "gi" },
                { languageId: "go", pattern: "x", flags: "" },
            ],
        });
        expect(css.getWordRangeAtPosition(at)).toEqual(new Range(0, 0, 0, 9));
        expect(other.getWordRangeAtPosition(at)).toEqual(new Range(0, 5, 0, 9));
    });

    it("the namespace listens to it", () => {
        const stub = makeStubRpc();
        buildVscodeNamespace(stub.rpc, createNodeExtHostDisk());
        expect(() => {
            stub.fire("languages.setWordDefinitions", { definitions: [] });
        }).not.toThrow();
    });
});
