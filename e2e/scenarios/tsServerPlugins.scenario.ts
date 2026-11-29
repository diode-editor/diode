import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// `contributes.typescriptServerPlugins`: an installed extension ships a tsserver plugin in its own node_modules, the
// built-in TypeScript loads it, and the plugin's completion entry shows next to TypeScript's own.

const PLUGIN_EXTENSION_ID = "diode-fixture.ts-server-plugin";
const pluginVsix = join(mkdtempSync(join(tmpdir(), "diode-ts-plugin-")), `${PLUGIN_EXTENSION_ID}-0.0.1.vsix`);
const sampleDir = resolve(repoRoot, "e2e", "fixtures", "tsServerPluginSample");

export default defineScenario({
    name: "ts-server-plugins",
    title: "TS server plugins: an extension's tsserver plugin adds its entry to TypeScript completion",
    open: [sampleDir, join(sampleDir, "main.ts")],
    installVsix: [pluginVsix],
    cols: 110,
    rows: 24,
    // Extension host scenarios run a subprocess and a language server — Linux only.
    skipOn: ["win32", "darwin"],
    prepare() {
        const result = spawnSync(
            process.execPath,
            [join(repoRoot, "scripts", "pack-vsix.mjs"), resolve(repoRoot, "e2e", "fixtures", "tsServerPlugin"), pluginVsix],
            { encoding: "utf8" },
        );
        if (result.status !== 0) throw new Error(`pack-vsix: ${result.stderr}`);
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("const value = 1;"));
        await editor.waitForReady();
        await editor.sendKey("Ctrl+End");
        await editor.sendText("diodeFix");
        // Until the server is up the popup holds only the document's words, and it does not ask again by itself.
        const deadline = Date.now() + 60_000;
        for (;;) {
            await editor.sendKey("Ctrl+Space");
            await editor.waitForNode("#suggestWidget", { timeoutMs: 10_000 });
            const shown = await editor
                .waitForText((t) => t.includes("diodeFixturePluginEntry"), { timeoutMs: 3_000 })
                .then(
                    () => true,
                    () => false,
                );
            if (shown) break;
            if (Date.now() > deadline) throw new Error("the plugin's entry never showed");
            await editor.sendKey("Escape");
        }
        await editor.capture("plugin completion");
    },
});
