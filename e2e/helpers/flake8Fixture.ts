import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ms-python.flake8 from the registry: flake8 and its LSP server are pure Python inside the universal vsix
// (`bundled/libs`), run by the interpreter ms-python.python finds — the machine's `python3`, no setting needed.

export const FLAKE8_ID = "ms-python.flake8";

/** flake8's message for the unused `import os` of `app.py` (pyflakes F401). */
export const FLAKE8_UNUSED_IMPORT = "'os' imported but unused";

/** Writes `app.py` (an unused import and a 58-character line, fine under the default 79) into `dir`; returns its path. */
export function writeFlake8Project(dir: string): string {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "app.py");
    writeFileSync(file, 'import os\n\n\ndef greet():\n    return "a line under 79 but longer than 40 characters"\n');
    return file;
}
