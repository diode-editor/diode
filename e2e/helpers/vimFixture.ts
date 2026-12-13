import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { GridSnapshot } from "@tuidom/core/rendering/gridSnapshot";

import { frameToText } from "./frame.ts";

// vscodevim.vim from the registry: pure JS, no toolchain. It overrides the `type` command, so printable keys reach it
// only when they go through that command; Escape and Ctrl chords come from its `contributes.keybindings`.

export const VIM_ID = "vscodevim.vim";

export const VIM_LINES = ["alpha beta gamma", "second line", "third foo line", "fourth foo"] as const;

/** Writes `notes.txt` with {@link VIM_LINES} into `dir`; returns its path. */
export function writeVimProject(dir: string): string {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "notes.txt");
    writeFileSync(file, `${VIM_LINES.join("\n")}\n`);
    return file;
}

/** Key by key, as a user types: a paste would go down the `paste` command, not through vim's `type`. */
export async function typeVimKeys(target: { sendKey(name: string): Promise<void> }, keys: string): Promise<void> {
    for (const char of keys) await target.sendKey(char === " " ? "Space" : char);
}

/**
 * The mode vim shows in the status bar (`-- NORMAL --`) and the caret shape it asks for: a block in Normal, a thin bar
 * in Insert and Visual (there vim draws the block over the selection end with a decoration).
 */
export function vimMode(frame: GridSnapshot, mode: "NORMAL" | "INSERT" | "VISUAL"): boolean {
    const shape = mode === "NORMAL" ? "block" : "bar";
    return frameToText(frame).includes(`-- ${mode} --`) && frame.cursorStyle?.shape === shape;
}
