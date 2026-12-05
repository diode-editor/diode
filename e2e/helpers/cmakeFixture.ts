import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { findShell } from "../../src/TestUtils/findShell.ts";

// ms-vscode.cmake-tools from the registry: universal, it runs the machine's `cmake` and compiler (the CI runner image
// has both).

export const CMAKE_TOOLS_ID = "ms-vscode.cmake-tools";

/** `hello` from `main.cpp` with one CTest test, `hello_runs`. */
const CMAKE_SAMPLE_DIR = fileURLToPath(new URL("../fixtures/cmakeSample", import.meta.url));

export const CMAKE_HELLO_OUTPUT = "Hello from CMake";

/** Copies the fixture into `dir`; returns its CMakeLists.txt. */
export function writeCMakeProject(dir: string): string {
    cpSync(CMAKE_SAMPLE_DIR, dir, { recursive: true });
    return join(dir, "CMakeLists.txt");
}

export function cmakeToolsMissing(): string | undefined {
    const missing = ["cmake", "g++"].filter((tool) => findShell(tool) === undefined);
    return missing.length === 0
        ? undefined
        : `${missing.join(", ")} not found in PATH — CMake Tools suites skipped (the CI runner image has both)`;
}
