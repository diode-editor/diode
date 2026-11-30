import { fileURLToPath } from "node:url";

import { findShell } from "../../src/TestUtils/findShell.ts";

// mads-hartmann.bash-ide-vscode runs its server from the vsix, but diagnostics come from the machine's `shellcheck`
// and Format Document from its `shfmt` (CI installs both with apt).

export const BASH_IDE_ID = "mads-hartmann.bash-ide-vscode";

/** `main.sh` sources `lib.sh`; `echo $x` is SC2086, the `if` is unformatted. */
export const BASH_IDE_SAMPLE_DIR = fileURLToPath(new URL("../fixtures/bashIdeSample", import.meta.url));

export function bashToolsMissing(): string | undefined {
    const missing = ["shellcheck", "shfmt"].filter((tool) => findShell(tool) === undefined);
    return missing.length === 0
        ? undefined
        : `${missing.join(", ")} not found in PATH — Bash IDE suites skipped (CI installs them with apt)`;
}
