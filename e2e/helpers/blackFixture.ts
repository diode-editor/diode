import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { findShell } from "../../src/TestUtils/findShell.ts";

// ms-python.black-formatter from the registry: black and its LSP server are pure Python inside the universal vsix
// (`bundled/libs`), run by the interpreter ms-python.python finds — the machine's `python3`, no setting needed.

export const BLACK_ID = "ms-python.black-formatter";

/**
 * A string, not a fixture file: it has NO final newline on purpose (`.editorconfig` would add one). Black appends
 * it with an edit at `(lineCount, 0)`, a line past the document, which has to land at the document end.
 */
export const BLACK_MESSY =
    "import os\n" +
    "def greet(name,greeting='Hello'):\n" +
    "  return f'{greeting}, {name}!'\n" +
    "values = {  'alpha':1,'beta':2,'gamma':3 }\n" +
    "print(greet( 'world' ), os.sep)";

/** black 26.5.1 output for {@link BLACK_MESSY} with the default line length. */
export const BLACK_FORMATTED =
    "import os\n\n\n" +
    'def greet(name, greeting="Hello"):\n' +
    '    return f"{greeting}, {name}!"\n\n\n' +
    'values = {"alpha": 1, "beta": 2, "gamma": 3}\n' +
    'print(greet("world"), os.sep)\n';

/** Writes `messy.py` into `dir`; returns its path. */
export function writeBlackProject(dir: string): string {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "messy.py");
    writeFileSync(file, BLACK_MESSY);
    return file;
}

/** Black as the Python formatter, and the save formats. */
export const BLACK_SETTINGS = {
    "[python]": { "editor.defaultFormatter": BLACK_ID, "editor.formatOnSave": true },
};

export function pythonMissing(): string | undefined {
    return findShell("python3") === undefined
        ? "python3 not found in PATH — Black Formatter suites skipped (black runs on the machine's Python ≥ 3.9)"
        : undefined;
}
