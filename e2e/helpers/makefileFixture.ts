import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { findShell } from "../../src/TestUtils/findShell.ts";

// ms-vscode.makefile-tools from the registry: universal, it runs the machine's `make` and the compiler the Makefile
// calls (the CI runner image has both).

export const MAKEFILE_TOOLS_ID = "ms-vscode.makefile-tools";

/** `hello` from `main.c` with GCC, plus `all` and `clean`. */
const MAKEFILE_SAMPLE_DIR = fileURLToPath(new URL("../fixtures/makefileSample", import.meta.url));

export const MAKEFILE_HELLO_OUTPUT = "Hello from Make";

/** The recipe of `hello` as make echoes it with an empty `CFLAGS`. */
export const MAKEFILE_HELLO_RECIPE = "gcc  -o hello main.c";

/**
 * `makefile.configureOnOpen` defaults to `null`, and only `null` makes the extension ask this on opening a folder
 * with a Makefile (`true`/`false` answer it for good).
 */
export const MAKEFILE_CONFIGURE_QUESTION = "Would you like to configure C++ IntelliSense";

/** Copies the fixture into `dir`; returns its Makefile. */
export function writeMakefileProject(dir: string): string {
    cpSync(MAKEFILE_SAMPLE_DIR, dir, { recursive: true });
    return join(dir, "Makefile");
}

export function makefileToolsMissing(): string | undefined {
    const missing = ["make", "gcc"].filter((tool) => findShell(tool) === undefined);
    return missing.length === 0
        ? undefined
        : `${missing.join(", ")} not found in PATH — Makefile Tools suites skipped (the CI runner image has both)`;
}
