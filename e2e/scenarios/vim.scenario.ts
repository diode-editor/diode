import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { frameToText } from "../helpers/frame.ts";
import { typeVimKeys, VIM_ID, VIM_LINES, vimMode, writeVimProject } from "../helpers/vimFixture.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario, type ScenarioDriver } from "./framework.ts";

// Vim from the marketplace: the REAL stock vscodevim.vim is installed by id. The demo walks the spec: Normal mode with
// a block caret, motions and edits (`w`, `dd`, `yy`+`p`, `u`, `.`), Insert mode and back, Visual `v`+`d`, `:w` and
// `/foo` + `n`.

const projectRoot = join(tmpdir(), "diode-scenario-vim");
const file = join(projectRoot, "notes.txt");

async function waitForMode(editor: ScenarioDriver, mode: "NORMAL" | "INSERT" | "VISUAL"): Promise<void> {
    await waitUntil(
        () => editor.captureFrame(),
        (frame) => vimMode(frame, mode),
        { describe: `vim in ${mode}`, timeoutMs: 20_000, intervalMs: 100 },
    );
}

/** The editor's lines as the frame shows them: `  N   text`. */
async function waitForLines(editor: ScenarioDriver, lines: readonly string[]): Promise<void> {
    await editor.waitForText((t) => lines.every((line, i) => new RegExp(`\\b${i + 1}\\s+${line}\\s`).test(t)));
}

export default defineScenario({
    name: "vim",
    title: "Vim from the marketplace: Normal mode, motions and edits, Insert, Visual, :w and search",
    open: [projectRoot, file],
    installVsix: [VIM_ID],
    network: true,
    cols: 100,
    rows: 16,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeVimProject(projectRoot);
        return Promise.resolve();
    },
    async run(editor) {
        await waitForLines(editor, VIM_LINES);
        await waitForMode(editor, "NORMAL");
        await editor.capture("normal");

        // `w` to `beta`, `x` deletes its `b`; `j` + `dd` deletes `second line`.
        await typeVimKeys(editor, "wx");
        await waitForLines(editor, ["alpha eta gamma"]);
        await typeVimKeys(editor, "jdd");
        await waitForLines(editor, ["alpha eta gamma", "third foo line", "fourth foo"]);
        // `yy` + `p` duplicates the line, `u` takes it back, `.` repeats `x`.
        await typeVimKeys(editor, "yyp");
        await waitForLines(editor, ["alpha eta gamma", "third foo line", "third foo line", "fourth foo"]);
        await editor.capture("yank-put");
        await typeVimKeys(editor, "u");
        await waitForLines(editor, ["alpha eta gamma", "third foo line", "fourth foo"]);
        await typeVimKeys(editor, "x.");
        await waitForLines(editor, ["alpha eta gamma", "ird foo line"]);

        // `i` types text, Escape is Normal again.
        await typeVimKeys(editor, "i");
        await waitForMode(editor, "INSERT");
        await typeVimKeys(editor, "th");
        await waitForLines(editor, ["alpha eta gamma", "third foo line"]);
        await editor.capture("insert");
        await editor.sendKey("Escape");
        await waitForMode(editor, "NORMAL");

        // Visual: `0v` + `ll` selects `thi`, `d` deletes it.
        await typeVimKeys(editor, "0vll");
        await waitForMode(editor, "VISUAL");
        await editor.capture("visual");
        await typeVimKeys(editor, "d");
        await waitForLines(editor, ["alpha eta gamma", "rd foo line"]);

        // `:w` writes the file.
        await typeVimKeys(editor, ":w");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes('"notes.txt" 3L'));
        const saved = readFileSync(file, "utf8");
        if (saved !== "alpha eta gamma\nrd foo line\nfourth foo\n") throw new Error(`notes.txt holds ${saved}`);
        await editor.capture("write");

        // `/foo` highlights the matches as it is typed, Enter goes to the first, `n` to the next.
        await typeVimKeys(editor, "gg/foo");
        await editor.waitForText((t) => t.includes("/foo"));
        if (frameToText(await editor.captureFrame()).includes("■"))
            throw new Error("the search highlight drew a swatch");
        await editor.capture("search");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("match 1 of 2"));
        await typeVimKeys(editor, "n");
        await editor.waitForText((t) => t.includes("match 2 of 2"));
        await editor.capture("search-next");
    },
});
