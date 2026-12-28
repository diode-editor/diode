import { describe, expect, it } from "vitest";

import type { IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { useBuiltinLanguageEditor } from "../../../TestUtils/builtinLanguageEditor.ts";

/** Real grammars and language configurations of the builtin packs, down to the frame. */
describe("Reindent Lines and Reindent Selected Lines in the builtin languages", () => {
    const editor = useBuiltinLanguageEditor(["lua", "typescript"]);

    /** The document, checked to be in the frame as it is. */
    function shownText(h: IAppHarness): string {
        h.testApp.render();
        const text = h.activeEditor().getText();
        // An indent guide may stand in the leading whitespace.
        const shown = h.testApp.backend.screenToString().replaceAll("▏", " ");
        text.split("\n").forEach((line, i) => {
            expect(shown).toContain(` ${String(i + 1)}   ${line}`);
        });
        return text;
    }

    async function reindented(file: string, text: string): Promise<string> {
        const h = editor.open(file, `|${text}`);
        await h.commands.execute("editor.action.reindentlines");
        return shownText(h);
    }

    const BROKEN_LUA = "if x then\nprint(1)\n      else\nif y then\nprint(2)\nend\n  end";

    it("[api:LanguageConfiguration.indentationRules] Reindent Lines restores the blocks of Lua in one undo step", async () => {
        const h = editor.open("a.lua", `|${BROKEN_LUA}`, { "editor.detectIndentation": false });
        await h.commands.execute("editor.action.reindentlines");
        expect(shownText(h)).toBe("if x then\n    print(1)\nelse\n    if y then\n        print(2)\n    end\nend");
        h.testApp.sendKey("Ctrl+Z");
        expect(shownText(h)).toBe(BROKEN_LUA);
        expect(h.activeEditor().isModified).toBe(false);
    });

    it("Reindent Selected Lines moves the caret's line, as vim `cc` runs it", async () => {
        const h = editor.open("a.lua", "if x then\n|print(1)\nprint(2)\nend");
        await h.commands.execute("editor.action.reindentselectedlines");
        expect(shownText(h)).toBe("if x then\n    print(1)\nprint(2)\nend");
    });

    // Upstream `workbench/contrib/codeEditor/test/node/autoindent.test.ts`.
    it.each([
        ["#25437: a bracket in a template", "const foo = `{`;\n    ", "const foo = `{`;\n"],
        ["a closing parenthesis", "function foo(\n    bar: string\n    ){}", "function foo(\n    bar: string\n){}"],
        ["a parameter", "function foo(\nbar: string\n){}", "function foo(\n    bar: string\n){}"],
        ["#86176: a quote in a comment", "if () { // '\nx = 4\n}", "if () { // '\n    x = 4\n}"],
        ["#141816: a bracket in a regex", "const r = /{/;\n   ", "const r = /{/;\n"],
        [
            "#29886: a comment before `)`",
            "function foo() {\n    bar(/*  */)\n};",
            "function foo() {\n    bar(/*  */)\n};",
        ],
        ["#209859: a multi-line template", "const foo = `a\n      b\n  c`", "const foo = `a\n      b\n  c`"],
    ])("TypeScript: %s", async (_name, text, expected) => {
        expect(await reindented("a.ts", text)).toBe(expected);
    });
});
