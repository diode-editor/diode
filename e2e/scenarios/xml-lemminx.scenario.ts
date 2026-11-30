import { resolve } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { waitUntil } from "../helpers/waitFor.ts";
import { XML_ID, XML_SAMPLE_DIR, XML_SETTINGS } from "../helpers/xmlFixture.ts";

import { defineScenario } from "./framework.ts";

// XML from the marketplace: the REAL stock redhat.vscode-xml (a platform-specific vsix with the native LemMinX
// binary, no Java) is installed by id. The demo covers the spec: the unclosed tag squiggle, the error and the
// completion from an XSD bound with xsi:noNamespaceSchemaLocation, auto-closing on `>`, Format Document and
// XML: Restart XML Language Server.

export default defineScenario({
    name: "xml-lemminx",
    title: "XML from the marketplace: LemMinX — unclosed tag, XSD validation and completion, auto-close, format",
    open: [XML_SAMPLE_DIR, resolve(XML_SAMPLE_DIR, "broken.xml")],
    installVsix: [XML_ID],
    network: true,
    settings: XML_SETTINGS,
    cols: 100,
    rows: 26,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    // The workspace has note.xsd: the extension offers its Workspace Index with a toast over the bottom of the frame.
    userKeybindings: [{ key: "ctrl+alt+n", command: "notifications.clearAll" }],
    async run(editor) {
        const undercurl = (describe: string): Promise<unknown> =>
            waitUntil(
                () => editor.captureFrame(),
                (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                { describe, timeoutMs: 180_000, intervalMs: 500 },
            );
        const quickOpen = async (file: string): Promise<void> => {
            await editor.sendKey("Ctrl+P");
            await editor.waitForNode("#quickInput");
            await editor.sendText(file);
            await editor.waitForText((t) => t.includes(file), { timeoutMs: 20_000 });
            await editor.sendKey("Enter");
        };

        // The unclosed `<item>`: the squiggle and its message in the hover (Ctrl+K Ctrl+U) on line 3.
        await editor.waitForText((t) => t.includes("<item>two"));
        await undercurl("undercurl under the unclosed tag");
        await editor.waitForText((t) => t.includes("Enable the Workspace Index"), { timeoutMs: 30_000 });
        await editor.sendKey("Ctrl+Alt+n");
        for (let i = 0; i < 2; i++) await editor.sendKey("ArrowDown");
        for (let i = 0; i < 4; i++) await editor.sendKey("ArrowRight");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("must be terminated by the matching end-tag"), {
            timeoutMs: 30_000,
        });
        await editor.capture("unclosed-tag");
        await editor.sendKey("Escape");

        // note.xml is bound to note.xsd: `<subject>` is not in the schema.
        await quickOpen("note.xml");
        await editor.waitForText((t) => t.includes("<subject>Reminder</subject>"));
        await undercurl("undercurl under the element the schema does not allow");

        // A new line after `<from>` (line 4), `<b` typed: the schema's `body` in the popup.
        await editor.sendKey("Ctrl+Home");
        for (let i = 0; i < 3; i++) await editor.sendKey("ArrowDown");
        await editor.sendKey("End");
        await editor.sendKey("Enter");
        await editor.sendKey("<");
        await editor.sendKey("b");
        await editor.waitForNode("#suggestWidget", { timeoutMs: 30_000 });
        await editor.waitForText((t) => t.includes("body"), { timeoutMs: 30_000 });
        await editor.capture("schema-completion");
        await editor.sendKey("Escape");
        await editor.sendKey("Backspace");
        await editor.sendKey("Backspace");

        // `<extra>` typed key by key at the end: the server closes the tag after the caret, once.
        await editor.sendKey("Ctrl+End");
        for (const char of "<extra>") await editor.sendKey(char);
        await editor.waitForText((t) => t.includes("<extra></extra>"), { timeoutMs: 30_000 });
        await editor.capture("auto-close");

        // messy.xml is one line: Format Document (Ctrl+K Ctrl+E) puts every element on its own line.
        await quickOpen("messy.xml");
        await editor.waitForText((t) => t.includes("<root><a>1</a>"));
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+E");
        await editor.waitForText((t) => t.includes("<c>2</c>") && !t.includes("<b><c>"), { timeoutMs: 30_000 });
        await editor.capture("format");

        // The server restarts and checks the documents again.
        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("XML: Restart XML Language Server");
        await editor.waitForText((t) => t.includes("Restart XML Language Server"), { timeoutMs: 20_000 });
        await editor.sendKey("Enter");
        await quickOpen("broken.xml");
        await undercurl("undercurl after the restart");
        await editor.capture("restart");
    },
});
