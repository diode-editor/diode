import { describe, expect, it } from "vitest";

import { useBuiltinLanguageEditor } from "../../../TestUtils/builtinLanguageEditor.ts";
import { typeText } from "../../../TestUtils/domQueries.ts";

/** Real grammars and language configurations of the builtin packs, down to the frame. */
describe("auto-indent on Enter in the builtin languages", () => {
    const editor = useBuiltinLanguageEditor(["lua", "ruby", "javascript", "php"]);

    /** The line typed after Enter, as the frame shows it; `|` in `text` is the caret. */
    function typedAfterEnter(file: string, text: string, settings?: Record<string, unknown>): string {
        const h = editor.open(file, text, settings);
        h.testApp.sendKey("Enter");
        typeText(h.testApp, "x");
        h.testApp.render();
        const { viewState } = h.activeEditor();
        const row = viewState.document.getLineContent(viewState.selections[0].active.line);
        expect(h.testApp.backend.screenToString()).toContain(` ${row}`);
        return row;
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
