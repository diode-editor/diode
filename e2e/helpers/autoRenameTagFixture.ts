import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { waitUntil } from "./waitFor.ts";

// formulahendry.auto-rename-tag from the registry: pure JS, its language server is a node script inside the vsix. On
// every edit inside a tag name it asks the server for the paired tag and renames it with `TextEditor.edit`.

export const AUTO_RENAME_TAG_ID = "formulahendry.auto-rename-tag";

/** Two nested `div`s: renaming the inner one must leave the outer pair alone. */
const PAGE = ["<div>", "  <p>hello</p>", "  <div>", "    <span>x</span>", "  </div>", "</div>", ""].join("\n");

/** Writes `index.html` (nested tags of the same name) into `dir`; returns its path. */
export function writeAutoRenameTagProject(dir: string): string {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "index.html");
    writeFileSync(file, PAGE);
    return file;
}

/** What both the marketplace check's session and a scenario's driver offer. */
interface IOutputDriver {
    getOutput(channel: string): Promise<string>;
}

/**
 * Waits for the extension's language server: it activates on `*`, but an edit made before its server is up renames
 * nothing. The server says so in the extension's output channel.
 */
export async function waitForAutoRenameTagServer(driver: IOutputDriver): Promise<void> {
    await waitUntil(
        () => driver.getOutput("Auto Rename Tag").catch(() => ""),
        (text) => text.includes("Auto Rename Tag has been initialized."),
        { describe: "the Auto Rename Tag server", timeoutMs: 60_000, intervalMs: 200 },
    );
}

/** Whether each of `parts` occurs in `text` exactly once (`<div>` is not a part of `</div>`). */
export function showsEachOnce(text: string, parts: readonly string[]): boolean {
    return parts.every((part) => text.split(part).length === 2);
}
