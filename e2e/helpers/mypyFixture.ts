import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ms-python.mypy-type-checker from the registry: mypy and its LSP server are pure Python inside the universal vsix
// (`bundled/libs`), run by the interpreter ms-python.python finds — the machine's `python3`, no setting needed.

export const MYPY_ID = "ms-python.mypy-type-checker";

/** mypy's message for both files of {@link writeMypyProject}. */
export const MYPY_ASSIGNMENT_ERROR = "Incompatible types in assignment";

/**
 * Writes `typed.py` (the one to open) and `unopened.py` (never opened: only `reportingScope: workspace` reports
 * it), each with one assignment error; returns the path of `typed.py`.
 */
export function writeMypyProject(dir: string): string {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "typed.py");
    writeFileSync(file, 'reply: int = "hi"\nprint(reply)\n');
    writeFileSync(join(dir, "unopened.py"), "label: str = 42\nprint(label)\n");
    return file;
}

/** The whole folder is checked, not only the open files. */
export const MYPY_SETTINGS = { "mypy-type-checker.reportingScope": "workspace" };
