import { fileURLToPath } from "node:url";

import { StyleFlags } from "@tuidom/core/common/styleFlags";
import type { GridSnapshot } from "@tuidom/core/rendering/gridSnapshot";

import { findTextCell } from "./frame.ts";

// myriad-dreamin.tinymist from the registry: the platform-specific vsix with the native `tinymist` binary (language
// server, Typst compiler and typstyle), no toolchain needed.

export const TINYMIST_ID = "myriad-dreamin.tinymist";

/**
 * `main.typ` compiles cleanly: a function, a heading, strong and emphasis markup (drawn bold and italic only by the
 * server's semantic tokens). `messy.typ` is badly spaced for Format Document.
 */
export const TYPST_SAMPLE_DIR = fileURLToPath(new URL("../fixtures/typstSample", import.meta.url));

/** `*Strong*` is bold only through the server's semantic tokens (the grammar leaves it plain): the server is up. */
export function strongIsBold(frame: GridSnapshot): boolean {
    const at = findTextCell(frame, "*Strong*");
    return at !== null && (frame.cells[at.y * frame.cols + at.x].style & StyleFlags.Bold) !== 0;
}
