import { findShell } from "../../src/TestUtils/findShell.ts";

/**
 * Skip reason for the ms-python tool extensions (Black Formatter, Mypy Type Checker, Flake8, Python Debugger): the tool
 * (and its LSP server) is bundled Python, run by the interpreter ms-python.python finds — the machine's `python3`.
 */
export function pythonMissing(): string | undefined {
    return findShell("python3") === undefined
        ? "python3 not found in PATH — Python tool suites skipped (black, mypy, flake8 and debugpy run on the machine's Python)"
        : undefined;
}
