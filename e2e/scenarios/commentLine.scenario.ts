import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");
const makefile = resolve(repoRoot, "e2e", "fixtures", "makefileSample", "Makefile");

export default defineScenario({
    name: "comment-line",
    title: "Toggle Line Comment (Ctrl+/) and Block Comment from language-configuration",
    open: [repoRoot, makefile, sampleFile],
    // A legacy terminal does not pass Shift+Alt+A, so the same command is bound to the reachable F6.
    userKeybindings: [{ key: "f6", command: "editor.action.blockComment" }],
    cols: 100,
    rows: 24,
    async run(editor) {
        await editor.waitForText((t) => t.includes("greeting"));

        await editor.sendKey("ArrowDown");
        await editor.sendKey("Ctrl+/");
        await editor.waitForText((t) => t.includes('// const greeting = "hello";'));
        await editor.capture("toggle-line");

        await editor.sendKey("Ctrl+/");
        await editor.waitForText((t) => t.includes('const greeting = "hello";') && !t.includes("// const greeting"));

        await editor.sendKey("ArrowDown");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("Shift+ArrowDown");
        await editor.sendKey("Shift+ArrowDown");
        await editor.sendKey("Shift+End");
        await editor.sendKey("Ctrl+/");
        await editor.waitForText((t) => t.includes("// export function greet") && t.includes("// }"));
        await editor.capture("toggle-selection");
        await editor.sendKey("Ctrl+/");
        await editor.waitForText((t) => !t.includes("// export function"));

        await editor.sendKey("Home");
        await editor.sendKey("ArrowUp");
        await editor.sendKey("ArrowUp");
        await editor.sendKey("ArrowUp");
        await editor.sendKey("Shift+End");
        await editor.sendKey("F6");
        await editor.waitForText((t) => t.includes("/* const answer = 42; */"));
        await editor.capture("block-comment");

        // The builtin make extension sets `noIndent`: the marker goes before the recipe's tab, not after it.
        await editor.sendKey("Ctrl+PageUp");
        await editor.waitForText((t) => t.includes("all: hello"));
        for (let line = 0; line < 5; line++) await editor.sendKey("ArrowDown");
        await editor.sendKey("Ctrl+/");
        await editor.waitForText((t) => /# {2,}\$\(CC\)/.test(t));
        await editor.capture("makefile-no-indent");
        await editor.sendKey("Ctrl+/");
        await editor.waitForText((t) => t.includes("$(CC) $(CFLAGS)") && !/# +\$\(CC\)/.test(t));
    },
});
