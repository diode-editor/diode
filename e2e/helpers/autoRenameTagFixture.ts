import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { GridSnapshot } from "@tuidom/core/rendering/gridSnapshot";

import { frameToText } from "./frame.ts";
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
interface IKeyDriver {
    sendKey(name: string): Promise<void>;
    captureFrame(): Promise<GridSnapshot>;
}

/**
 * Types `char` at the caret and waits until the frame shows `expected`, the paired tag renamed by the extension. The
 * extension activates on `*` but answers only once its language server is up: an edit made before that renames
 * nothing, so the char is taken back with Backspace and typed again until the server answers.
 */
export async function typeUntilRenamed(
    driver: IKeyDriver,
    char: string,
    expected: (text: string) => boolean,
    timeoutMs = 60_000,
): Promise<GridSnapshot> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        await driver.sendKey(char);
        try {
            return await waitUntil(
                () => driver.captureFrame(),
                (frame) => expected(frameToText(frame)),
                { describe: "the paired tag renamed", timeoutMs: 5_000, intervalMs: 200 },
            );
        } catch (err) {
            if (Date.now() > deadline) throw err;
            await driver.sendKey("Backspace");
        }
    }
}

/** Whether each of `parts` occurs in `text` exactly once (`<div>` is not a part of `</div>`). */
export function showsEachOnce(text: string, parts: readonly string[]): boolean {
    return parts.every((part) => text.split(part).length === 2);
}

/** Whether the frame shows the pair `<name>` … `</name>`, each tag once. */
export function showsPair(text: string, name: string): boolean {
    return showsEachOnce(text, [`<${name}>`, `</${name}>`]);
}
