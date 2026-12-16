import { resolve } from "node:path";

import type { ScenarioDriver } from "./framework.ts";
import { defineScenario, repoRoot } from "./framework.ts";

// Resources of an extension's file system provider (`registerFileSystemProvider`) open as ordinary tabs: the
// writable `memfs:` is edited and saved through the provider, the read-only `rofs:` refuses typing, and so does
// `memfs:/locked.txt`, one file the writable provider marks `FilePermission.Readonly` in its stat. The provider's
// extension activates only on `onFileSystem:memfs`/`rofs`: the first open from another extension wakes it and waits.

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-memfs");

/** The tab label row: row 1 is the tabs' top lines, row 3 their baseline. */
const TAB_ROW = 2;
const tabRow = (text: string): string => text.split("\n")[TAB_ROW] ?? "";

async function runCommand(editor: ScenarioDriver, title: string): Promise<void> {
    await editor.sendKey("F1");
    await editor.waitForNode("#quickInput");
    await editor.sendText(title);
    await editor.waitForText((t) => t.includes(title));
    await editor.sendKey("Enter");
}

export default defineScenario({
    name: "extension-file-system-tab",
    title: "Extension file system provider: memfs: and rofs: resources as tabs on first open, save through the provider",
    seedUserData: userData,
    cols: 100,
    rows: 16,
    async run(editor) {
        await editor.waitForReady();
        // The provider's extension is not active: its status bar item isn't there yet.
        await editor.waitForText((t) => !t.includes("memfs:-"));

        // The first open activates it and shows the provider's text at once, in three tabs named by their basename:
        // the read-only scheme's, the locked file's and the writable, active one.
        await runCommand(editor, "MemFS Demo: Open Files");
        await editor.waitForText(
            (t) =>
                tabRow(t).includes("readme.md") &&
                tabRow(t).includes("locked.txt") &&
                tabRow(t).includes("a.txt") &&
                t.includes("gamma") &&
                t.includes("memfs:-"),
            { timeoutMs: 20_000 },
        );
        await editor.capture("tabs");

        // An edit makes the tab dirty; Ctrl+S writes through the provider.
        await editor.sendText("edited ");
        await editor.sendKey("Ctrl+S");
        await editor.waitForText((t) => t.includes("memfs:saved:edited") && t.includes("edited alpha"));
        await editor.capture("saved");

        // The locked file of the writable scheme: typing changes nothing either.
        await editor.sendKey("Ctrl+PageUp");
        await editor.waitForText((t) => t.includes("The provider marks this file read-only."));
        await editor.sendText("typed ");
        await editor.waitForText((t) => t.includes("# Locked") && !t.includes("typed"));
        await editor.capture("locked");

        // The read-only scheme's tab: typing changes nothing.
        await editor.sendKey("Ctrl+PageUp");
        await editor.waitForText((t) => t.includes("This file system is read-only."));
        await editor.sendText("typed ");
        await editor.waitForText((t) => t.includes("# Read me") && !t.includes("typed"));
        await editor.capture("readonly");
    },
});
