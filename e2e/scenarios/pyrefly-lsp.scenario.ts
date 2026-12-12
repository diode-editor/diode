import { resolve } from "node:path";

import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, repoRoot } from "./framework.ts";

// Python from the marketplace: the REAL stock meta.pyrefly (a platform-specific vsix with the native pyrefly server) is
// installed by id. The demo covers the visible part: a type error squiggle and its hover, a hover from another file,
// completion after a dot (items without a range filter by the word after it) and the Overrides code lens, which
// reads `vscode.executeDocumentSymbolProvider`. The empty `pyrefly.toml` of the sample turns type errors on.

const sampleDir = resolve(repoRoot, "e2e", "fixtures", "pyreflySample");
const mainFile = resolve(sampleDir, "main.py");
const helperFile = resolve(sampleDir, "helper.py");

/** A squiggle is drawn as undercurl (StyleFlags.Undercurl === 8): the "server is up" signal. */
const UNDERCURL = 8;

export default defineScenario({
    name: "pyrefly-lsp",
    title: "Python from the marketplace: Pyrefly — type error, hover, completion after a dot, Overrides code lens",
    open: [sampleDir, helperFile, mainFile],
    installVsix: ["meta.pyrefly"],
    network: true,
    cols: 100,
    rows: 28,
    // Extension host scenarios run a subprocess and a native server: Linux only.
    skipOn: ["win32", "darwin"],
    async run(editor) {
        await editor.waitForText((t) => t.includes('reply: int = "hi"'));
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => frame.cells.some((cell) => (cell.style & UNDERCURL) !== 0),
            { describe: "undercurl squiggle from pyrefly", timeoutMs: 180_000, intervalMs: 500 },
        );

        // The caret on `"hi"` (line 5, column 14) → hover (Ctrl+K Ctrl+U): the message of the type error.
        for (let i = 0; i < 4; i++) await editor.sendKey("ArrowDown");
        for (let i = 0; i < 14; i++) await editor.sendKey("ArrowRight");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("is not assignable to `int`"), { timeoutMs: 60_000 });
        await editor.capture("type-error");

        // `greet` on the next line: the signature and the docstring from helper.py.
        await editor.sendKey("Escape");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("Home");
        for (let i = 0; i < 7; i++) await editor.sendKey("ArrowRight");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("Return a greeting for name."), { timeoutMs: 60_000 });
        await editor.capture("hover");

        // `os.pa` typed key by key on a new line: the popup narrows to the members with a word starting with `pa`,
        // ordered like VS Code's `fuzzyScore`: the lower-case `pardir` above `PathLike`, no mid-word `fspath`.
        await editor.sendKey("Escape");
        await editor.sendKey("End");
        await editor.sendKey("Enter");
        for (const char of "os.pa") await editor.sendKey(char);
        await editor.waitForText(
            (t) => {
                const rows = t.split("\n");
                const pardir = rows.findIndex((row) => /pardir\s/.test(row));
                const pathLike = rows.findIndex((row) => /PathLike\s/.test(row));
                return pardir >= 0 && (pathLike < 0 || pardir < pathLike) && !/fspath\s/.test(t) && !t.includes("CLD_");
            },
            { timeoutMs: 60_000 },
        );
        await editor.capture("completion");

        // helper.py: the Overrides / Implemented by code lenses above both `run` methods.
        await editor.sendKey("Escape");
        await editor.sendKey("Ctrl+PageUp");
        await editor.waitForText((t) => t.includes("Overrides Base.run") && t.includes("Implemented by Child.run"), {
            timeoutMs: 60_000,
        });
        await editor.capture("code-lens");
    },
});
