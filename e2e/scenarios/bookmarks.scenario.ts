import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
    BOOKMARKS_FIRST_LINE,
    BOOKMARKS_ID,
    BOOKMARKS_LAST_LINE,
    BOOKMARKS_LAST_LINE_NUMBER,
    BOOKMARKS_SECOND_LINE,
    clickBookmarksTreeRow,
    clickMenuItem,
    openLineNumberMenu,
    waitForBookmarkIcons,
    waitForNoBookmarkIcon,
    writeBookmarksProject,
} from "../helpers/bookmarksFixture.ts";

import { frameToText } from "../helpers/frame.ts";

import { defineScenario, palette } from "./framework.ts";

// Bookmarks from the marketplace: the REAL stock alefragnani.Bookmarks is installed by id. The demo covers the spec:
// Toggle draws the gutter icon (its SVG `gutterIconPath`), the extension's keys jump between bookmarks, the Bookmarks
// tree lists them and a row jumps to its line in the same tab, List previews a line while the quick pick keeps the keys,
// Toggle Labeled asks for a label shown in the tree, the line's menu of a line number adds and removes a bookmark
// (`editor/lineNumber/context`), and the bookmarks come back after a reload (the extension keeps them in the
// workspace state).

const projectRoot = join(tmpdir(), "diode-scenario-bookmarks");
const file = join(projectRoot, "sum.js");
const LABEL = "the result";
const ON_LAST_LINE = `Ln ${String(BOOKMARKS_LAST_LINE_NUMBER)}, Col 1`;
/** The comment line: no bookmark on it until the line's menu adds one. */
const COMMENT = "// Bookmarks jump";

export default defineScenario({
    name: "bookmarks",
    title: "Bookmarks from the marketplace: gutter icon, jumps, the Bookmarks tree, a labeled bookmark, after a reload",
    open: [projectRoot, file],
    installVsix: [BOOKMARKS_ID],
    network: true,
    cols: 120,
    rows: 24,
    settings: { "bookmarks.sideBar.expanded": true },
    userKeybindings: [{ key: "ctrl+alt+r", command: "workbench.action.reloadWindow" }],
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeBookmarksProject(projectRoot);
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes(BOOKMARKS_FIRST_LINE));
        await editor.waitForReady();
        await palette(editor, "Bookmarks: Toggle");
        await waitForBookmarkIcons(editor, [BOOKMARKS_FIRST_LINE]);
        await editor.capture("toggle");

        // Ctrl+Alt+K/L/J — the extension's own keys for Toggle, Jump to Next and Jump to Previous. The file ends with a
        // newline: the last line is one above the bottom.
        await editor.sendKey("Ctrl+End");
        await editor.sendKey("ArrowUp");
        await editor.sendKey("Ctrl+Alt+K");
        await waitForBookmarkIcons(editor, [BOOKMARKS_LAST_LINE]);
        await editor.sendKey("Ctrl+Alt+L");
        await editor.waitForText((t) => t.includes("Ln 1, Col 1"));
        await editor.sendKey("Ctrl+Alt+J");
        await editor.waitForText((t) => t.includes(ON_LAST_LINE));
        await editor.capture("jumps");

        // The Bookmarks tree: a click on a row moves the caret there, the file stays in its one tab.
        await palette(editor, "View: Show Bookmarks");
        await clickBookmarksTreeRow(editor, BOOKMARKS_FIRST_LINE, 1);
        await editor.capture("tree");

        // Bookmarks: List previews the line of the active item and keeps the keys: ArrowDown and Enter pick the last.
        await palette(editor, "Bookmarks: List");
        await editor.waitForText((t) => t.includes("Type a line number or a piece of code to navigate to"));
        await editor.sendKey("ArrowDown");
        await editor.waitForText((t) => t.includes(ON_LAST_LINE));
        await editor.capture("list");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => !t.includes("Type a line number") && t.includes(ON_LAST_LINE));

        // Toggle Labeled on line 2: the input box asks for the label, the tree shows it after ✎.
        await editor.sendKey("Ctrl+Home");
        await editor.sendKey("ArrowDown");
        await palette(editor, "Bookmarks: Toggle Labeled");
        await editor.waitForText((t) => t.includes("Type a label for your bookmark"));
        await editor.sendText(LABEL);
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes(`✎ ${LABEL} (Ln 2`), { timeoutMs: 20_000 });
        await editor.capture("labeled");

        // The line's menu: a right click on a line number offers Add Bookmark there, Remove Bookmark once it has one.
        await openLineNumberMenu(editor, COMMENT, "Add Labeled Bookmark");
        await editor.capture("line-menu");
        await clickMenuItem(editor, "Add Bookmark");
        await waitForBookmarkIcons(editor, [COMMENT]);
        const marked = await openLineNumberMenu(editor, COMMENT, "Remove Bookmark");
        if (frameToText(marked).includes("Add Bookmark")) {
            throw new Error("Add Bookmark is offered on a line with a bookmark");
        }
        await editor.capture("line-menu-remove");
        await clickMenuItem(editor, "Remove Bookmark");
        await waitForNoBookmarkIcon(editor, COMMENT);
        await openLineNumberMenu(editor, COMMENT, "Add Labeled Bookmark");
        await clickMenuItem(editor, "Add Labeled Bookmark");
        await editor.waitForText((t) => t.includes("Type a label for your bookmark"));
        await editor.sendKey("Escape");

        // The reloading window takes its socket along: the key gets no answer (docs/TESTING.md).
        await editor.sendKey("Ctrl+Alt+R").catch(() => undefined);
        await editor.reconnect();
        await editor.waitForReady();
        await waitForBookmarkIcons(editor, [BOOKMARKS_FIRST_LINE, BOOKMARKS_SECOND_LINE, BOOKMARKS_LAST_LINE]);
        await palette(editor, "View: Show Bookmarks");
        await editor.waitForText((t) => t.includes(`✎ ${LABEL}`), { timeoutMs: 20_000 });
        await editor.capture("after-reload");
    },
});
