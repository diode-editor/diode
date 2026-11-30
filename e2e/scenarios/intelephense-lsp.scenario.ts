import { resolve } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, repoRoot } from "./framework.ts";

// PHP from the marketplace: the REAL stock bmewburn.vscode-intelephense-client (a universal vsix, the server is a node
// script inside it, no PHP needed) is installed by id. The demo covers the free features of the spec: the
// "Undefined function" squiggle, the hover on a built-in function, completion of methods of a class from another file
// and go to definition into that file.

const sampleDir = resolve(repoRoot, "e2e", "fixtures", "intelephenseSample");
const mainFile = resolve(sampleDir, "main.php");

export default defineScenario({
    name: "intelephense-lsp",
    title: "PHP from the marketplace: Intelephense — undefined function, hover on strlen, completion, go to definition",
    open: [sampleDir, mainFile],
    installVsix: ["bmewburn.vscode-intelephense-client"],
    network: true,
    cols: 100,
    rows: 26,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    // The "Intelephense updated" toast of the first activation covers the bottom of the frame.
    userKeybindings: [{ key: "ctrl+alt+n", command: "notifications.clearAll" }],
    async run(editor) {
        await editor.waitForText((t) => t.includes("undefined_function_call();"));
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
            { describe: "undercurl squiggle from intelephense", timeoutMs: 180_000, intervalMs: 500 },
        );
        await editor.waitForText((t) => t.includes("Intelephense updated"), { timeoutMs: 30_000 });
        await editor.sendKey("Ctrl+Alt+n");

        // The caret on `undefined_function_call` (line 8) → hover (Ctrl+K Ctrl+U): the message of the diagnostic.
        for (let i = 0; i < 7; i++) await editor.sendKey("ArrowDown");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("Undefined function 'App\\undefined_function_call'"), {
            timeoutMs: 60_000,
        });
        await editor.capture("undefined-function");

        // `strlen` on line 7: the documentation of the built-in function from the bundled stubs.
        await editor.sendKey("Escape");
        await editor.sendKey("ArrowUp");
        for (let i = 0; i < 6; i++) await editor.sendKey("ArrowRight");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("Get string length"), { timeoutMs: 60_000 });
        await editor.capture("hover");

        // `$greeter->` typed key by key on a new last line: the methods of Greeter from Greeter.php.
        await editor.sendKey("Escape");
        await editor.sendKey("Ctrl+End");
        for (const char of "$greeter->") await editor.sendKey(char);
        await editor.waitForText((t) => t.includes("farewell") && t.includes("greet"), { timeoutMs: 60_000 });
        await editor.capture("completion");

        // F12 on `Greeter` of `new Greeter()` (line 5): Greeter.php opens on the class.
        await editor.sendKey("Escape");
        await editor.sendKey("Ctrl+Home");
        for (let i = 0; i < 4; i++) await editor.sendKey("ArrowDown");
        for (let i = 0; i < 16; i++) await editor.sendKey("ArrowRight");
        await editor.sendKey("F12");
        await editor.waitForText((t) => t.includes("Greeter.php") && t.includes("Builds greetings."), {
            timeoutMs: 60_000,
        });
        await editor.capture("go-to-definition");
    },
});
