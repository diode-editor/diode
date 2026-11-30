import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineScenario } from "./framework.ts";

// Configure Snippets (#1297): the palette's "Snippets: Configure Snippets" offers a new global file, a new file for
// the workspace folder and a `<language>.json` per language. Picking TypeScript creates the profile's
// `snippets/typescript.json` from the template and opens it; once saved, its snippet is suggested in a `.ts` file
// above the language's items, without a restart.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-configure-snippets-"));
const tsFile = join(sampleDir, "sample.ts");

export default defineScenario({
    name: "configure-snippets",
    title: "Configure Snippets: a user snippets file from the template, its snippet suggested once saved",
    open: [sampleDir, tsFile],
    cols: 100,
    rows: 20,
    settings: { "diode.lsp.typescript.enabled": false },
    async prepare() {
        writeFileSync(tsFile, "const items = [1, 2, 3];\n");
    },
    async run(editor) {
        await editor.waitForText((text) => text.includes("const items"));
        await editor.waitForReady();

        await editor.sendKey("Ctrl+Shift+P");
        await editor.sendText("Configure Snippets");
        await editor.waitForText((text) => text.includes("Snippets: Configure Snippets"));
        await editor.sendKey("Enter");
        await editor.waitForText(
            (text) =>
                text.includes("Select Snippets File or Create Snippets") && text.includes("New Snippets file for"),
        );
        await editor.capture("picker");

        await editor.sendText("typescript");
        await editor.waitForText((text) => text.includes("(TypeScript)"));
        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.includes("Place your snippets for typescript here"));
        await editor.capture("template-opened");

        await editor.sendKey("Ctrl+A");
        await editor.sendText('{"Hello": {"prefix": "hello", "body": "console.log(\'hello $1\');"}}');
        await editor.sendKey("Ctrl+S");
        await editor.waitForText((text) => text.includes("typescript.json ×"));

        await editor.sendKey("Ctrl+PageUp");
        await editor.waitForText((text) => text.includes("const items") && !text.includes('"Hello"'));
        await editor.sendKey("Ctrl+End");
        await editor.sendText("hel");
        await editor.sendKey("Ctrl+Space");
        await editor.waitForText((text) => /hello\s+Hello/.test(text));
        await editor.capture("user-snippet-suggested");

        await editor.sendKey("Enter");
        await editor.waitForText((text) => text.includes("console.log('hello ');"));
        await editor.capture("inserted");
    },
});
