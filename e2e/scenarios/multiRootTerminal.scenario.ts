import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// Folders `a` and `b` (shown as `backend`). The command is on an F key: the legacy tier cannot encode Ctrl+Shift+`.

const fixture = resolve(repoRoot, "e2e", "fixtures", "multiRoot");

export default defineScenario({
    name: "multi-root-terminal",
    title: "Multi-root: a new terminal asks which folder to start in",
    open: [resolve(fixture, "multiRoot.code-workspace")],
    cols: 110,
    rows: 26,
    env: {
        SHELL: "/bin/bash",
        PS1: "diode$ ",
        PROMPT_COMMAND: "",
    },
    userKeybindings: [{ key: "f7", command: "workbench.action.terminal.new" }],
    // node-pty is Unix-only in the current packaging (as in terminal.scenario.ts).
    skipOn: ["win32", "darwin"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("backend"));
        await editor.sendKey("F7");
        await editor.waitForText((t) => t.includes("Select current working directory for new terminal"));
        await editor.capture("pick-folder");

        await editor.sendText("backend");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("TERMINAL") && !t.includes("Select current working directory"));
        // Only the end of the path: a long checkout path wraps at the panel edge.
        await editor.sendText("pwd | tail -c 12");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => /\s\smultiRoot\/b\s/u.test(t));
        await editor.capture("second-folder");
    },
});
