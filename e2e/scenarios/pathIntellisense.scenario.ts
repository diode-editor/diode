import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { textInBox } from "../helpers/frame.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, type ScenarioDriver } from "./framework.ts";

// Path Intellisense from the marketplace: the REAL stock christian-kohler.path-intellisense installed by id. The demo
// covers the spec: files and folders after `"./` in an import, a folder picked and `/` going on into it,
// `path-intellisense.mappings`, the `baseUrl` of tsconfig.json and HTML `src="./`. With `js/ts.suggest.paths: false`
// (the extension's readme) the built-in TypeScript adds no path items of its own, so each name shows once.

const projectRoot = join(tmpdir(), "diode-scenario-path-intellisense");

const WORKSPACE_SETTINGS = {
    "js/ts.suggest.paths": false,
    "path-intellisense.mappings": { "@shared": "${workspaceFolder}/shared" },
};

const FILES: Readonly<Record<string, string>> = {
    "tsconfig.json": '{ "compilerOptions": { "baseUrl": "src" } }\n',
    "src/main.js": "",
    "src/util.js": "export const a = 1;\n",
    "src/lib/helper.js": "export const h = 1;\n",
    "src/models/user.js": "export const u = 1;\n",
    "src/index.html": "<img src=>\n",
    "shared/colors.js": "export const red = 1;\n",
    "shared/theme/dark.js": "export const dark = 1;\n",
};

/** The explorer lists the same names: only the popup's own cells count. */
async function waitForPopup(editor: ScenarioDriver, describe: string, done: (popup: string) => boolean): Promise<void> {
    await waitUntil(
        async () => {
            const widget = await editor.waitForNode("#suggestWidget", { timeoutMs: 60_000 });
            return textInBox(await editor.captureFrame(), widget.box);
        },
        done,
        { describe, timeoutMs: 60_000, intervalMs: 500 },
    );
}

/** Typed, not pasted: the quote and the slash are the extension's trigger characters. */
async function typeKeys(editor: ScenarioDriver, text: string): Promise<void> {
    for (const ch of text) await editor.sendKey(ch);
}

/** A new line `import <name> from "<prefix>/`: a paste up to the prefix, the slash typed. */
async function importFrom(editor: ScenarioDriver, name: string, prefix: string): Promise<void> {
    await editor.sendKey("End");
    await editor.sendKey("Enter");
    await editor.sendText(`import ${name} from `);
    await editor.sendKey('"');
    await editor.sendText(prefix);
    await editor.sendKey("/");
}

export default defineScenario({
    name: "path-intellisense",
    title: "Path Intellisense from the marketplace: files in imports, into a folder, mappings, baseUrl, HTML",
    // index.html opens first: its HTML server is up by the time the demo gets to it.
    open: [projectRoot, join(projectRoot, "src", "index.html"), join(projectRoot, "src", "main.js")],
    installVsix: ["christian-kohler.path-intellisense"],
    network: true,
    cols: 100,
    rows: 24,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    timeoutMs: 180_000,
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        for (const [path, text] of Object.entries(FILES)) {
            mkdirSync(dirname(join(projectRoot, path)), { recursive: true });
            writeFileSync(join(projectRoot, path), text);
        }
        mkdirSync(join(projectRoot, ".diode"));
        writeFileSync(join(projectRoot, ".diode", "settings.json"), JSON.stringify(WORKSPACE_SETTINGS, null, 4));
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForReady();
        await editor.sendText("import x from ");
        await typeKeys(editor, '"./');
        await waitForPopup(
            editor,
            "files and folders next to main.js",
            (p) => p.includes("util.js") && p.includes("lib"),
        );
        await editor.capture("import-files");

        // Folders sort first: Enter takes `lib`, the slash goes on into it.
        await editor.sendKey("Enter");
        // Accept waits up to 300 ms for the item's resolve: a key typed sooner lands before the insertion.
        await editor.waitForText((t) => t.includes('import x from "./lib"'));
        await editor.sendKey("/");
        await waitForPopup(editor, "helper.js inside lib", (p) => p.includes("helper.js"));
        await editor.capture("into-folder");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes('import x from "./lib/helper"'));

        await importFrom(editor, "y", "@shared");
        await waitForPopup(editor, "the @shared mapping", (p) => p.includes("theme") && p.includes("colors.js"));
        await editor.capture("mapping");
        await editor.sendKey("Escape");

        // `models` is a folder in the tsconfig.json `baseUrl`.
        await importFrom(editor, "u", "models");
        await waitForPopup(editor, "models in the baseUrl", (p) => p.includes("user.js"));
        await editor.capture("tsconfig-base-url");
        await editor.sendKey("Escape");

        // In HTML the built-in HTML server answers with its own path items (folders end in `/`), as in VS Code.
        await editor.sendKey("Ctrl+P");
        await editor.waitForNode("#quickInput");
        await editor.sendText("index.html");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("<img src=>"));
        await editor.sendKey("End");
        await editor.sendKey("ArrowLeft");
        await typeKeys(editor, '"./');
        await waitForPopup(editor, "the HTML server's paths", (p) => p.includes("lib/") && p.includes("models/"));
        await editor.capture("html-src");
    },
});
