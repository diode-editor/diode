import { resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// The built-in JSON language features (upstream's json-language-features, ships with the binary): the file names its
// schema with `$schema`; the wrong type under `1` is a schema error, `"` offers the schema's keys with their
// description, and the hover on a key shows its description.

const jsonFile = resolve(repoRoot, "e2e", "fixtures", "jsonSample", "config.json");

export default defineScenario({
    name: "json-language-features",
    title: "Built-in JSON: schema validation, key completion, key hover",
    open: [jsonFile],
    cols: 110,
    rows: 24,
    // Extension host scenarios run a subprocess — Linux only.
    skipOn: ["win32", "darwin"],
    async run(editor) {
        // `1` on line 3.
        await editor.sendKey("ArrowDown");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("End");
        await editor.sendKey("ArrowLeft");
        // The server comes up with the extension: ask the hover until the schema error is in it.
        const deadline = Date.now() + 40_000;
        for (;;) {
            await palette(editor, "Show Hover");
            try {
                await editor.waitForText((t) => t.includes('Incorrect type. Expected "boolean"'), { timeoutMs: 3_000 });
                break;
            } catch (error) {
                if (Date.now() > deadline) throw error;
                await editor.sendKey("Escape");
            }
        }
        await editor.capture("schema-error");
        await editor.sendKey("Escape");

        // A new key: `"` opens the completion with the schema's keys.
        await editor.sendKey("End");
        await editor.sendText(",");
        await editor.sendKey("Enter");
        await editor.sendKey('"');
        await editor.waitForNode("#suggestWidget", { timeoutMs: 20_000 });
        await editor.waitForText((t) => t.includes("quoteProps"));
        await editor.capture("key-completion");
        await editor.sendKey("Escape");

        // `semi` on line 3.
        await editor.sendKey("ArrowUp");
        await editor.sendKey("Home");
        for (let i = 0; i < 4; i++) await editor.sendKey("ArrowRight");
        await palette(editor, "Show Hover");
        await editor.waitForText((t) => t.includes("Print semicolons at the ends of statements"), { timeoutMs: 20_000 });
        await editor.capture("key-hover");
    },
});
