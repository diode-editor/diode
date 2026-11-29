import { cpSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { installSvelte, linkSvelteRuntime, SVELTE_SAMPLE_DIR } from "../../src/TestUtils/svelteFixture.ts";

import { textInBox } from "../helpers/frame.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario } from "./framework.ts";

// typescript-svelte-plugin of stock svelte.svelte-vscode: with `svelte.enable-ts-plugin` the built-in TypeScript
// knows the props of a component imported into a `.ts` file. Out of the repository, as in `svelte-lsp`: inside it the
// server takes in diode's own node_modules.
const sampleDir = join(tmpdir(), "diode-scenario-svelte-ts-plugin");
const mainFile = join(sampleDir, "main.ts");

export default defineScenario({
    name: "svelte-ts-plugin",
    title: "Svelte TypeScript plugin: a .ts file completes the props of a Svelte component",
    open: [sampleDir, mainFile],
    installVsix: ["svelte.svelte-vscode"],
    network: true,
    cols: 130,
    rows: 24,
    // Without the words of the document: `label` in the popup must be TypeScript's.
    settings: {
        "svelte.enable-ts-plugin": true,
        "svelte.ask-to-enable-ts-plugin": false,
        "editor.wordBasedSuggestions": "off",
    },
    // Extension host scenarios run a subprocess and a language server — Linux only.
    skipOn: ["win32", "darwin"],
    async prepare() {
        rmSync(sampleDir, { recursive: true, force: true });
        cpSync(SVELTE_SAMPLE_DIR, sampleDir, { recursive: true });
        // A Svelte project has `svelte` installed; the plugin leaves any other project alone.
        const installed = await installSvelte();
        linkSvelteRuntime(installed.extensionPath, sampleDir);
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("props: { label"));
        await editor.waitForReady();
        // `props: { lab|el: "Save" }`, line 3: Ctrl+Space offers the props of Button.svelte.
        await editor.sendKey("Ctrl+G");
        await editor.sendText("3:71");
        await editor.sendKey("Enter");
        // Until the server is up there is nothing to show, and the popup does not ask again by itself.
        await waitUntil(
            async () => {
                await editor.sendKey("Escape");
                await editor.sendKey("Ctrl+Space");
                const widget = await editor.waitForNode("#suggestWidget", { timeoutMs: 3_000 }).catch(() => null);
                if (widget === null) return "";
                return textInBox(await editor.captureFrame(), widget.box);
            },
            (popup) => popup.includes("label"),
            { describe: "the props of Button.svelte in the popup", timeoutMs: 90_000, intervalMs: 1_000 },
        );
        await editor.capture("props of Button.svelte in main.ts");
    },
});
