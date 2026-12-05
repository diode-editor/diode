import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CMAKE_HELLO_OUTPUT, CMAKE_TOOLS_ID, cmakeToolsMissing, writeCMakeProject } from "../helpers/cmakeFixture.ts";

import { defineScenario, palette } from "./framework.ts";

// CMake Tools from the marketplace: the REAL stock ms-vscode.cmake-tools installed by id, on the machine's cmake and
// g++. The demo covers the spec: the kit quick pick, Configure into build/, the CMake view with Project Status and the
// target in Project Outline, Build (F7) with its output, the target run in the terminal, and CTest.

const projectRoot = join(tmpdir(), "diode-scenario-cmake-tools");

export default defineScenario({
    name: "cmake-tools",
    title: "CMake Tools from the marketplace: kits, Configure, Project Outline, Build, Run, CTest",
    open: [projectRoot, join(projectRoot, "CMakeLists.txt")],
    installVsix: [CMAKE_TOOLS_ID],
    network: true,
    requires: cmakeToolsMissing,
    cols: 130,
    rows: 36,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    timeoutMs: 300_000,
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeCMakeProject(projectRoot);
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes("Select a Kit for") && t.includes("[Scan for kits]"), {
            timeoutMs: 120_000,
        });
        await editor.sendText("GCC");
        await editor.waitForText((t) => t.includes("Using compilers:"));
        await editor.capture("kit");
        await editor.sendKey("Enter");

        await palette(editor, "View: Show CMake");
        await editor.waitForText((t) => t.includes("hello (Executable)"), { timeoutMs: 120_000 });
        await editor.capture("project-outline");

        await editor.sendKey("F7");
        await editor.waitForText((t) => t.includes("Build finished with exit code 0"), { timeoutMs: 120_000 });
        await editor.capture("build");

        await palette(editor, "CMake: Run Without Debugging");
        await editor.waitForText((t) => t.includes(CMAKE_HELLO_OUTPUT), { timeoutMs: 60_000 });
        await editor.capture("run");

        await palette(editor, "CMake: Run Tests");
        await editor.waitForText((t) => t.includes("100% tests passed"), { timeoutMs: 60_000 });
        await editor.capture("ctest");
    },
});
