import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

const luaFile = resolve(repoRoot, "e2e", "fixtures", "autoIndent.lua");
const pythonFile = resolve(repoRoot, "e2e", "fixtures", "electricBracket.py");

export default defineScenario({
    name: "auto-indent",
    title: "Enter and typing follow the indentation rules of the language: Lua after `then`, Lua `end`; Reindent Lines; a Python `]` under its bracket",
    open: [repoRoot, pythonFile, luaFile],
    cols: 100,
    rows: 24,
    async run(editor) {
        await editor.waitForText((t) => t.includes("local x = 1"));

        await editor.sendKey("Ctrl+End");
        await editor.sendText("if x then");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Ln 3, Col 5"));
        await editor.sendText("print(x)");
        await editor.waitForText((t) => / {5}print\(x\)/.test(t));
        await editor.capture("lua-after-then");

        // A plain statement keeps the indentation of the block.
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Ln 4, Col 5"));
        await editor.capture("lua-inside-the-block");

        // `end` goes back under its `if` as soon as it is typed. By keys: `sendText` arrives as one paste.
        for (const key of "end") await editor.sendKey(key);
        await editor.waitForText((t) => t.includes("Ln 4, Col 4"));
        await editor.capture("lua-end-under-its-if");

        // Reindent Lines puts broken indentation back by the blocks.
        await editor.sendKey("Enter");
        await editor.sendText("if y then\nprint(y)\n      else\nprint(0)\n  end");
        await editor.waitForText((t) => t.includes("Ln 9, Col 6"));
        await editor.capture("lua-broken-indentation");
        await editor.sendKey("F1");
        await editor.waitForText((t) => t.includes(">"));
        await editor.sendText("Reindent Lines");
        await editor.waitForText((t) => /Reindent Lines[^]*Reindent Lines/.test(t));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Ln 9, Col 4"));
        await editor.capture("lua-reindented");

        // Python has brackets but no indentation rules: `]` finds the line of its `[`.
        await editor.sendKey("Ctrl+PageUp");
        await editor.waitForText((t) => t.includes("sizes = ["));
        await editor.sendKey("Ctrl+End");
        await editor.sendText(" ".repeat(12));
        await editor.waitForText((t) => t.includes("Ln 4, Col 13"));
        await editor.capture("python-inside-the-list");
        await editor.sendKey("]");
        await editor.waitForText((t) => t.includes("Ln 4, Col 6"));
        await editor.capture("python-bracket-under-its-line");
    },
});
