import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario } from "./framework.ts";

// `contributes.jsonValidation` of a stock extension: markdownlint declares its schema for `.markdownlint.json`, and the
// built-in JSON language features take it from the installed extension — a wrong value gets a squiggle, a new key
// completes the extension's rules.

const sampleDir = join(tmpdir(), "diode-scenario-json-validation");
const configFile = join(sampleDir, ".markdownlint.json");

export default defineScenario({
    name: "json-validation-stock",
    title: "Schemas of extensions: markdownlint's schema checks and completes .markdownlint.json",
    open: [sampleDir, configFile],
    installVsix: ["DavidAnson.vscode-markdownlint"],
    network: true,
    cols: 110,
    rows: 26,
    // Extension host scenarios run a subprocess — Linux only.
    skipOn: ["win32", "darwin"],
    prepare() {
        rmSync(sampleDir, { recursive: true, force: true });
        mkdirSync(sampleDir, { recursive: true });
        writeFileSync(configFile, '{\n  "MD013": 5\n}\n');
        return Promise.resolve();
    },
    async run(editor) {
        // `5` against the rule's boolean-or-object schema.
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
            { describe: "undercurl from the markdownlint schema", timeoutMs: 60_000, intervalMs: 500 },
        );
        await editor.capture("schema-error");

        // A new key: `"` opens the completion with the extension's rules.
        await editor.sendKey("ArrowDown");
        await editor.sendKey("End");
        await editor.sendText(",");
        await editor.sendKey("Enter");
        await editor.sendKey('"');
        await editor.waitForNode("#suggestWidget", { timeoutMs: 20_000 });
        await editor.sendText("MD04");
        await editor.waitForText((t) => t.includes("MD041"));
        await editor.capture("rule-completion");
    },
});
