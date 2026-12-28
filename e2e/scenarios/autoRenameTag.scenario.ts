import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
    AUTO_RENAME_TAG_ID,
    showsEachOnce,
    waitForAutoRenameTagServer,
    writeAutoRenameTagProject,
} from "../helpers/autoRenameTagFixture.ts";

import { defineScenario, type ScenarioDriver } from "./framework.ts";

// Auto Rename Tag from the marketplace: the REAL stock formulahendry.auto-rename-tag is installed by id. The demo covers
// the spec: an edit in an opening tag renames its closing tag, an edit in a closing tag renames the opening one, only
// the edited pair of nested tags of the same name changes, one Undo takes both back, and
// `auto-rename-tag.activationOnLanguage` (here `["html"]`) leaves an XML file alone.

const projectRoot = join(tmpdir(), "diode-scenario-auto-rename-tag");
const xmlFile = join(projectRoot, "note.xml");

/** Whether the frame shows the pair `<name>` … `</name>`, each tag once. */
function showsPair(text: string, name: string): boolean {
    return showsEachOnce(text, [`<${name}>`, `</${name}>`]);
}

/** Presses `keys` at the caret inside the tag name `name`, each after the paired tag followed the one before. */
async function editTagName(editor: ScenarioDriver, keys: readonly string[], name: string): Promise<void> {
    let current = name;
    for (const key of keys) {
        current = key === "Backspace" ? current.slice(0, -1) : current + key;
        const expected = current;
        await editor.sendKey(key);
        await editor.waitForText((t) => showsPair(t, expected));
    }
}

export default defineScenario({
    name: "auto-rename-tag",
    title: "Auto Rename Tag from the marketplace: the paired tag follows, nested pairs, Undo, activationOnLanguage",
    open: [projectRoot, join(projectRoot, "index.html")],
    installVsix: [AUTO_RENAME_TAG_ID],
    network: true,
    cols: 100,
    rows: 20,
    settings: { "auto-rename-tag.activationOnLanguage": ["html"] },
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeAutoRenameTagProject(projectRoot);
        writeFileSync(xmlFile, "<note>\n  <to>you</to>\n</note>\n");
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("<span>x</span>"));
        await waitForAutoRenameTagServer(editor);

        // The outer `<div>` (line 1) becomes `<division>`: its closing tag on line 6 follows, the inner pair stays. Each
        // letter waits for its rename, as a person types: a much faster one races the extension's own server.
        await editor.sendKey("Ctrl+Home");
        await editor.sendKey("End");
        await editor.sendKey("ArrowLeft");
        await editTagName(editor, ["i", "s", "i", "o", "n"], "div");
        await editor.waitForText((t) => showsEachOnce(t, ["<division>", "</division>", "<div>", "</div>"]));
        await editor.capture("opening-tag");
        // HTML completion may have opened on the typed name: it would take the arrows.
        await editor.sendKey("Escape");

        // The inner closing tag (line 5): `</div>` → `</dl>` renames only the inner opening tag. The name
        // never gets empty: the letter after `</` makes the line a closing one again and moves it (`autoIndent: full`),
        // and the extension does not follow an edit that takes the indentation along.
        await editor.sendKey("ArrowDown");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("ArrowDown");
        await editor.sendKey("End");
        await editor.sendKey("ArrowLeft");
        await editTagName(editor, ["Backspace", "Backspace", "l"], "div");
        await editor.waitForText((t) => showsEachOnce(t, ["<division>", "</division>", "<dl>", "</dl>"]));
        await editor.capture("closing-tag");

        // A letter and its rename are one undo step: Ctrl+Z takes back both, and the extension leaves the pair alone.
        await editTagName(editor, ["s"], "dl");
        await editor.sendKey("Ctrl+Z");
        await editor.waitForText((t) => showsPair(t, "dl"));
        await editor.capture("undo");

        // note.xml is not in activationOnLanguage: its closing tag stays as it was.
        await editor.sendKey("Ctrl+P");
        await editor.waitForNode("#quickInput");
        await editor.sendText("note.xml");
        await editor.waitForText((t) => t.includes("note.xml"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("<to>you</to>"));
        await editor.sendKey("Ctrl+Home");
        await editor.sendKey("End");
        await editor.sendKey("ArrowLeft");
        await editor.sendKey("s");
        await editor.waitForText((t) => t.includes("<notes>") && t.includes("</note>"));
        await editor.capture("activation-on-language");
    },
});
