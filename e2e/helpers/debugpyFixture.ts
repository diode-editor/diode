import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ms-python.debugpy from the registry: debugpy is bundled Python inside the vsix (`bundled/libs/debugpy`), run by the
// interpreter ms-python.python (a dependency from the registry) finds — the machine's `python3`, no setting needed.

export const DEBUGPY_ID = "ms-python.debugpy";

/** `total = a + b` is line 2, `result = add(x, y)` line 9. */
export const DEBUGPY_APP =
    "def add(a, b):\n" +
    "    total = a + b\n" +
    "    return total\n" +
    "\n" +
    "\n" +
    "def main():\n" +
    "    x = 2\n" +
    "    y = 3\n" +
    "    result = add(x, y)\n" +
    '    print("result", result)\n' +
    "\n" +
    "\n" +
    "main()\n";

/** A `debugpy` launch configuration; the program's output goes to the Debug Console. */
export const DEBUGPY_LAUNCH = {
    version: "0.2.0",
    configurations: [
        {
            name: "Run app",
            type: "debugpy",
            request: "launch",
            program: "${workspaceFolder}/app.py",
            console: "internalConsole",
        },
    ],
};

/** Writes `app.py` and `.diode/launch.json` into `dir`; returns the path of `app.py`. */
export function writeDebugpyProject(dir: string): string {
    mkdirSync(join(dir, ".diode"), { recursive: true });
    writeFileSync(join(dir, ".diode", "launch.json"), JSON.stringify(DEBUGPY_LAUNCH, null, 4) + "\n");
    const file = join(dir, "app.py");
    writeFileSync(file, DEBUGPY_APP);
    return file;
}
