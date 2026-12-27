import { describe, expect, it } from "vitest";

import { useBuiltinLanguageEditor } from "../../../TestUtils/builtinLanguageEditor.ts";
import { typeText } from "../../../TestUtils/domQueries.ts";

/** Real grammars and language configurations of the builtin packs, down to the frame. */
describe("notIn of auto-closing pairs in the builtin languages", () => {
    const editor = useBuiltinLanguageEditor(["javascript", "python", "makefile"]);

    /** `|` in `text` is the caret; returns the caret's row of the frame after typing. */
    function rowAfterTyping(file: string, text: string, typed: string): string {
        const h = editor.open(file, text);
        const { line } = h.activeEditor().viewState.selections[0].active;
        typeText(h.testApp, typed);
        h.testApp.render();
        const documentRow = h.activeEditor().getText().split("\n")[line];
        expect(h.testApp.backend.screenToString()).toContain(documentRow);
        return documentRow;
    }

    it.each([
        ["a template string", "const a = `it |`;", "'", "const a = `it '`;"],
        ["code inside a template string", "const a = `it ${b + |}`;", "'", "const a = `it ${b + ''}`;"],
        ["a comment", "// see |", "`", "// see `"],
        ["an empty line of a block comment", "/*\n|\n*/", "'", "'"],
        ["a comment, for a pair without notIn", "// see |", "(", "// see ()"],
        ["code", "const a = |;", "'", "const a = '';"],
        ["code after a word", "html|", "`", "html``"],
        ["a string typed key by key", "|", `a = "it 'is`, `a = "it 'is"`],
    ])("JavaScript: %s", (_where, text, typed, expected) => {
        expect(rowAfterTyping("a.js", text, typed)).toBe(expected);
    });

    it.each([
        ["a string", 'a = "it |"', "'", `a = "it '"`],
        ["a comment", "# see |", "'", "# see '"],
        ["a comment, for a pair excluded only from strings", "# see |", '"', '# see ""'],
        ["the third quote of a docstring", "|", '"""', '"""'],
        ["code", "a = |", "'", "a = ''"],
        ["a prefixed string", "a = f|", "'", "a = f''"],
    ])("Python: %s", (_where, text, typed, expected) => {
        expect(rowAfterTyping("a.py", text, typed)).toBe(expected);
    });

    // `contributes.grammars[].tokenTypes` of the stock packs turns these scopes into code (`other`),
    // although their names contain `string`.
    it.each([
        ["right after `${` of a template string", "a.js", "const a = `it ${|}`;", "'", "const a = `it ${''}`;"],
        ["a template string typed key by key", "a.js", "|", "a = `it ${'b", "a = `it ${'b'}`"],
        ["a make function call", "Makefile", "A = $(shell echo |)", "'", "A = $(shell echo '')"],
    ])("tokenTypes of the grammar contribution: %s", (_where, file, text, typed, expected) => {
        expect(rowAfterTyping(file, text, typed)).toBe(expected);
    });
});
