import { describe, expect, it } from "vitest";

import type { IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { useBuiltinLanguageEditor } from "../../../TestUtils/builtinLanguageEditor.ts";
import { typeText } from "../../../TestUtils/domQueries.ts";

/** Types `keys`; the caret's line after them, checked to be in the frame as it is. */
function typedRow(h: IAppHarness, keys: string): string {
    typeText(h.testApp, keys);
    h.testApp.render();
    const { viewState } = h.activeEditor();
    const { line } = viewState.selections[0].active;
    const row = viewState.document.getLineContent(line);
    // The gutter: the line number and three cells; an indent guide may stand in the leading whitespace.
    const shown = h.testApp.backend.screenToString().replaceAll("▏", " ");
    expect(shown).toContain(` ${String(line + 1)}   ${row}`);
    return row;
}

/** Real grammars and language configurations of the builtin packs, down to the frame. */
describe("auto-indent on Enter in the builtin languages", () => {
    const editor = useBuiltinLanguageEditor(["lua", "ruby", "javascript", "php"]);

    /** The line typed after Enter, as the frame shows it; `|` in `text` is the caret. */
    function typedAfterEnter(file: string, text: string, settings?: Record<string, unknown>): string {
        const h = editor.open(file, text, settings);
        h.testApp.sendKey("Enter");
        return typedRow(h, "x");
    }

    it.each([
        ["Lua: after `then`", "a.lua", "if x then|", "    x"],
        ["Lua: a commented `then`", "a.lua", "-- if x then|", "x"],
        ["Lua: after a plain statement of a block", "a.lua", "if x then\n    y = 1|", "    x"],
        ["Ruby: after `def`", "a.rb", "def foo|", "    x"],
        ["JavaScript: after an `if` without braces", "a.js", "if (a)|", "    x"],
        ["JavaScript: a bracket in a string", "a.js", "const a = 'b {'|", "x"],
        ["JavaScript: a doc comment goes on", "a.js", "/**\n * a|\n */", " * x"],
        ["PHP: a bracket in a string", "a.php", "<?php\n$a = '{';|", "x"],
    ])("%s", (_name, file, text, expected) => {
        expect(typedAfterEnter(file, text)).toBe(expected);
    });

    it.each([
        ["none", "x", "x"],
        ["keep", "    x", "    x"],
        ["brackets", "    x", "        x"],
        ["advanced", "    x", "        x"],
        ["full", "        x", "        x"],
    ])("editor.autoIndent: %s", (autoIndent, afterThen, afterBracket) => {
        const settings = { "editor.autoIndent": autoIndent };
        expect(typedAfterEnter("a.lua", "    if x then|", settings)).toBe(afterThen);
        expect(typedAfterEnter("a.lua", "    a = {|", settings)).toBe(afterBracket);
    });

    it("the setting of the language beats the plain one", () => {
        const settings = { "editor.autoIndent": "none", "[lua]": { "editor.autoIndent": "full" } };
        expect(typedAfterEnter("a.lua", "    if x then|", settings)).toBe("        x");
    });

    it("Insert Line Below follows the same rules, wherever the caret is", async () => {
        const h = editor.open("a.lua", "if| x then\nend");
        await h.commands.execute("editor.action.insertLineAfter");
        expect(h.activeEditor().getText()).toBe("if x then\n    \nend");
    });

    it("[api:LanguageConfiguration.indentationRules] a layer of an extension replaces the rules of the file", () => {
        const layer = editor.configurations().register("lua", {
            indentationRules: { increaseIndentPattern: { pattern: "GO$", flags: "i" }, decreaseIndentPattern: "^x" },
        });
        try {
            expect(typedAfterEnter("a.lua", "go|")).toBe("    x");
        } finally {
            layer.dispose();
        }
    });
});

describe("auto-indent while typing in the builtin languages", () => {
    const editor = useBuiltinLanguageEditor(["lua", "ruby", "cpp", "vb"]);

    /** The caret's line after `keys`, as the frame shows it. */
    function typed(file: string, text: string, keys: string, settings?: Record<string, unknown>): string {
        return typedRow(editor.open(file, text, settings), keys);
    }

    it.each([
        ["Lua: `end` returns to its `if`", "a.lua", "if x then\n    y = 1\n    |", "end", "end"],
        ["Lua: inside a nested block", "a.lua", "do\n    if x then\n        |", "end", "    end"],
        ["Lua: a word that only starts like `end`", "a.lua", "if x then\n    y = 1\n    |", "en", "    en"],
        ["Lua: `end` in a comment", "a.lua", "if x then\n    |", "-- end", "    -- end"],
        ["Ruby: `end`", "a.rb", "def foo\n  a = 1\n  |", "end", "end"],
        ["Ruby: `in` moves only as a keyword", "a.rb", "def foo\n        i|", "n", "        in"],
        ["Ruby: `in` and a space", "a.rb", "def foo\n        i|", "n ", "in "],
        ["C++: `}`", "a.cpp", "int main() {\n    return 0;\n    |", "}", "}"],
        ["Visual Basic: `End If`", "a.vb", "If True Then\n    Some code\n    End I|", "f", "End If"],
    ])("[api:IndentationRule.decreaseIndentPattern] %s", (_name, file, text, keys, expected) => {
        expect(typed(file, text, keys)).toBe(expected);
    });

    it("editor.autoIndent below full types only the text", () => {
        const text = "if x then\n    y = 1\n    |";
        expect(typed("a.lua", text, "end", { "editor.autoIndent": "advanced" })).toBe("    end");
    });
});

describe("electric brackets in the builtin languages", () => {
    const editor = useBuiltinLanguageEditor(["typescript", "java", "json"]);

    it.each([
        ["TypeScript: under its `function`", "a.ts", "function f() {\n    return 1;\n            |", "none", "}"],
        ["TypeScript: a brace in a string", "a.ts", "{\n  const a = '{';\n    |", "none", "}"],
        ["JSON: the inner object", "a.json", '{\n    "a": {\n        "b": 1\n        |\n}', "none", "    }"],
        ["Java: no indentation rules", "A.java", "class A {\n    void f() {\n        |\n}", "full", "    }"],
    ])("[api:LanguageConfiguration.brackets] %s", (_name, file, text, autoIndent, expected) => {
        const h = editor.open(file, text, { "editor.autoIndent": autoIndent });
        expect(typedRow(h, "}")).toBe(expected);
    });
});
