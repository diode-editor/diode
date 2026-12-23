import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
    ensureEslintLibrary,
    ESLINT_FLAT_CONFIG,
    ESLINT_ID,
    linkEslintLibrary,
    LINT_JS,
} from "../../src/TestUtils/eslintFixture.ts";

import { defineScenario, palette } from "./framework.ts";

// The stock extension: `web` has no `no-unused-vars` in its config, `api` turns `no-extra-semi` off by its settings.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-multi-root-eslint-"));
const inWorkspace = (...names: string[]): string => join(sampleDir, ...names);
const count = (text: string, message: string): number => text.split(message).length - 1;
const SEMI = "Unnecessary semicolon.";
const UNUSED = "is assigned a value but never used";

export default defineScenario({
    name: "multi-root-eslint",
    title: "Multi-root: stock ESLint lints each folder by its own config and its own eslint.* settings",
    open: [inWorkspace("shop.code-workspace"), inWorkspace("web", "app.js"), inWorkspace("api", "server.js")],
    installVsix: [ESLINT_ID],
    network: true,
    // Only ESLint in Problems: the built-in TypeScript diagnoses .js too.
    settings: { "diode.lsp.typescript.enabled": false },
    cols: 120,
    rows: 28,
    skipOn: ["win32", "darwin"],
    prepare() {
        writeFileSync(inWorkspace("shop.code-workspace"), '{ "folders": [{ "path": "web" }, { "path": "api" }] }\n');
        const library = ensureEslintLibrary();
        for (const [folder, file, config] of [
            ["web", "app.js", 'export default [{ rules: { "no-extra-semi": "error" } }];\n'],
            ["api", "server.js", ESLINT_FLAT_CONFIG],
        ]) {
            mkdirSync(inWorkspace(folder, ".diode"), { recursive: true });
            writeFileSync(inWorkspace(folder, ".diode", "settings.json"), "{}\n");
            writeFileSync(inWorkspace(folder, "eslint.config.mjs"), config);
            writeFileSync(inWorkspace(folder, file), LINT_JS);
            linkEslintLibrary(inWorkspace(folder), library);
        }
        return Promise.resolve();
    },
    async run(editor) {
        const slow = { timeoutMs: 180_000 };
        await editor.waitForReady();
        await palette(editor, "View: Toggle Problems");
        await editor.waitForText((t) => count(t, SEMI) === 2 && count(t, UNUSED) === 1, slow);
        await editor.capture("own-configs");

        writeFileSync(
            inWorkspace("api", ".diode", "settings.json"),
            JSON.stringify({ "eslint.options": { overrideConfig: { rules: { "no-extra-semi": "off" } } } }),
        );
        await editor.waitForText((t) => count(t, SEMI) === 1 && count(t, UNUSED) === 1, slow);
        await editor.capture("settings-of-one-folder");
    },
});
