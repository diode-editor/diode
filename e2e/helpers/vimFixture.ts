import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { GridSnapshot } from "@tuidom/core/rendering/gridSnapshot";

import { dumpFrame, findTextCell, frameToText } from "./frame.ts";
import { waitUntil } from "./waitFor.ts";

// vscodevim.vim from the registry: pure JS, no toolchain. It overrides the `type` command, so printable keys reach it
// only when they go through that command; Escape and Ctrl chords come from its `contributes.keybindings`.

export const VIM_ID = "vscodevim.vim";

export const VIM_LINES = ["alpha beta gamma", "second line", "third foo line", "fourth foo"] as const;

export type VimMode = "NORMAL" | "INSERT" | "VISUAL";

interface IVimTarget {
    sendKey(name: string): Promise<void>;
    captureFrame(): Promise<GridSnapshot>;
}

/** Writes `notes.txt` with {@link VIM_LINES} into `dir`; returns its path. */
export function writeVimProject(dir: string): string {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "notes.txt");
    writeFileSync(file, `${VIM_LINES.join("\n")}\n`);
    return file;
}

/** Key by key, as a user types: a paste would go down the `paste` command, not through vim's `type`. */
export async function typeVimKeys(target: Pick<IVimTarget, "sendKey">, keys: string): Promise<void> {
    for (const char of keys) await target.sendKey(char === " " ? "Space" : char);
}

async function waitForFrame(
    target: IVimTarget,
    describe: string,
    predicate: (frame: GridSnapshot) => boolean,
): Promise<GridSnapshot> {
    return waitUntil(() => target.captureFrame(), predicate, {
        describe,
        timeoutMs: 20_000,
        intervalMs: 100,
        diagnose: (frame) => dumpFrame(frame as GridSnapshot),
    });
}

/**
 * The mode vim shows in the status bar (`-- NORMAL --`) and the caret shape it asks for: a block in Normal, a thin bar
 * in Insert and Visual (there vim draws the block over the selection end with a decoration).
 */
export async function waitForVimMode(target: IVimTarget, mode: VimMode): Promise<void> {
    const shape = mode === "NORMAL" ? "block" : "bar";
    await waitForFrame(
        target,
        `vim in ${mode}`,
        (frame) => frame.cursorStyle?.shape === shape && frameToText(frame).includes(`-- ${mode} --`),
    );
}

/**
 * `gg/foo` from Normal mode: vim highlights the first match, in the line ending ` foo line`, as it is typed. Its
 * highlight type is an `after` with only a background, which draws nothing after the match — no `■` swatch.
 */
export async function searchFooWithoutSwatch(target: IVimTarget): Promise<void> {
    await typeVimKeys(target, "gg/foo");
    const frame = await waitForFrame(target, "the first foo highlighted", (f) => {
        const line = findTextCell(f, " foo line");
        if (line === null) return false;
        const bg = (dx: number) => f.cells[line.y * f.cols + line.x + dx].bg;
        return bg(1) !== bg(0);
    });
    if (frameToText(frame).includes("■")) throw new Error(`the search highlight drew a swatch\n${dumpFrame(frame)}`);
}
