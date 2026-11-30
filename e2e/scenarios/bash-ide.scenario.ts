import { resolve } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { bashToolsMissing, BASH_IDE_ID } from "../helpers/bashIdeFixture.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, repoRoot } from "./framework.ts";

// Bash from the marketplace: the REAL stock mads-hartmann.bash-ide-vscode (a universal vsix, bash-language-server is a
// node script inside it) is installed by id. Diagnostics come from the machine's shellcheck, formatting from its
// shfmt. The demo covers the spec: the SC2086 squiggle, the hover on a function from a sourced file, F12 into that
// file, completion of an own function and Format Document.

const sampleDir = resolve(repoRoot, "e2e", "fixtures", "bashIdeSample");
const mainFile = resolve(sampleDir, "main.sh");

export default defineScenario({
    name: "bash-ide",
    title: "Bash from the marketplace: Bash IDE — shellcheck squiggle, hover, go to definition, completion, shfmt",
    open: [sampleDir, mainFile],
    installVsix: [BASH_IDE_ID],
    network: true,
    requires: bashToolsMissing,
    cols: 100,
    rows: 26,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    async run(editor) {
        await editor.waitForText((t) => t.includes('greet "world"'));
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
            { describe: "undercurl squiggle from shellcheck", timeoutMs: 120_000, intervalMs: 500 },
        );

        // The caret on `$x` (line 6) → hover (Ctrl+K Ctrl+U): the SC2086 message.
        for (let i = 0; i < 5; i++) await editor.sendKey("ArrowDown");
        for (let i = 0; i < 6; i++) await editor.sendKey("ArrowRight");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("Double quote to prevent globbing"), { timeoutMs: 30_000 });
        await editor.capture("shellcheck");

        // `greet` on line 7, defined in the sourced lib.sh: the comment above the definition.
        await editor.sendKey("Escape");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("Home");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("Prints a greeting for the given name."), { timeoutMs: 30_000 });
        await editor.capture("hover");

        // `gre` typed key by key on the last line: the own function next to the `grep` command.
        await editor.sendKey("Escape");
        await editor.sendKey("Ctrl+End");
        for (const char of "gre") await editor.sendKey(char);
        await editor.waitForText((t) => t.includes("greet") && t.includes("grep"), { timeoutMs: 30_000 });
        await editor.capture("completion");
        await editor.sendKey("Escape");
        for (let i = 0; i < 3; i++) await editor.sendKey("Backspace");

        // Format Document (Ctrl+K Ctrl+E): shfmt adds the space before `then` and indents the `if` body.
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+E");
        await editor.waitForText((t) => t.includes('if [ -n "$x" ]; then'), { timeoutMs: 30_000 });
        await editor.capture("format");

        // F12 on `greet` (line 7): lib.sh opens on the function.
        for (let i = 0; i < 5; i++) await editor.sendKey("ArrowUp");
        await editor.sendKey("Home");
        await editor.sendKey("F12");
        await editor.waitForText((t) => t.includes("lib.sh") && t.includes("greet() {"), { timeoutMs: 30_000 });
        await editor.capture("go-to-definition");
    },
});
