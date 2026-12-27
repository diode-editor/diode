import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

const luaFile = resolve(repoRoot, "e2e", "fixtures", "autoIndent.lua");

export default defineScenario({
    name: "auto-indent",
    title: "Enter and typing follow the indentation rules of the language: Lua after `then`, Lua `end`",
    open: [repoRoot, luaFile],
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
    },
});
