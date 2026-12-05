import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { findTextCell } from "../helpers/frame.ts";
import {
    MAKEFILE_CONFIGURE_QUESTION,
    MAKEFILE_HELLO_OUTPUT,
    MAKEFILE_TOOLS_ID,
    makefileToolsMissing,
    writeMakefileProject,
} from "../helpers/makefileFixture.ts";

import { defineScenario, palette } from "./framework.ts";

// Makefile Tools from the marketplace: the REAL stock ms-vscode.makefile-tools installed by id, on the machine's make
// and gcc. The demo covers the spec: configure on open (make's dry-run), Project Outline in the Makefile view, the
// configuration and the build target picked in quick picks, Build the current target, and the binary run in the
// terminal.

const projectRoot = join(tmpdir(), "diode-scenario-makefile-tools");

/** Two configurations for the quick pick; Debug passes `CFLAGS=-g`, so the build line shows which one built. */
const WORKSPACE_SETTINGS = {
    "makefile.configurations": [
        { name: "Debug", makeArgs: ["CFLAGS=-g"], problemMatchers: ["$gcc"] },
        { name: "Release", makeArgs: ["CFLAGS=-O2"] },
    ],
};

export default defineScenario({
    name: "makefile-tools",
    title: "Makefile Tools from the marketplace: configure, Project Outline, configuration and target, Build, Run",
    open: [projectRoot, join(projectRoot, "Makefile")],
    installVsix: [MAKEFILE_TOOLS_ID],
    network: true,
    requires: makefileToolsMissing,
    cols: 130,
    rows: 36,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    timeoutMs: 240_000,
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeMakefileProject(projectRoot);
        mkdirSync(join(projectRoot, ".diode"));
        writeFileSync(join(projectRoot, ".diode", "settings.json"), JSON.stringify(WORKSPACE_SETTINGS, null, 4));
        return Promise.resolve();
    },
    async run(editor) {
        const question = await editor.waitForText((t) => t.includes(MAKEFILE_CONFIGURE_QUESTION), {
            timeoutMs: 120_000,
        });
        await editor.capture("configure-on-open");
        const yes = findTextCell(question, "[ Yes ]");
        if (yes === null) throw new Error("the configure-on-open question has no Yes button");
        await editor.click(yes.x + 2, yes.y);
        // The follow-up asks whether to always configure; the demo leaves the setting alone.
        await palette(editor, "Notifications: Clear All");

        await palette(editor, "View: Show Makefile");
        await editor.waitForText((t) => t.includes("Build target: [Unset]"), { timeoutMs: 30_000 });

        await palette(editor, "Makefile: Set the current build configuration");
        await editor.waitForText((t) => t.includes("Debug") && t.includes("Release"));
        await editor.sendText("Debug");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Configuration: [Debug]"), { timeoutMs: 30_000 });

        await palette(editor, "Makefile: Set the target to be built by make");
        await editor.waitForText((t) => t.includes("clean") && t.includes("hello"), { timeoutMs: 30_000 });
        await editor.capture("targets");
        await editor.sendText("hello");
        await editor.sendKey("Enter");
        // Picking a target reconfigures; the shot waits for its progress toast to close.
        await editor.waitForText((t) => t.includes("Build target: [hello]") && !t.includes("Configuring"), {
            timeoutMs: 30_000,
        });
        await editor.capture("project-outline");

        await palette(editor, "Makefile: Build the current target");
        await editor.waitForText((t) => t.includes("gcc -g -o hello main.c") && !t.includes("Building the current"), {
            timeoutMs: 60_000,
        });
        await editor.capture("build");

        await palette(editor, "Makefile: Set the make launch configuration");
        await editor.waitForText((t) => t.includes(">hello()"), { timeoutMs: 30_000 });
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Launch target: [hello]"), { timeoutMs: 30_000 });
        await palette(editor, "Makefile: Run the selected binary target in the terminal");
        await editor.waitForText((t) => t.includes(MAKEFILE_HELLO_OUTPUT) && !t.includes("Building the current"), {
            timeoutMs: 60_000,
        });
        await editor.capture("run");
    },
});
