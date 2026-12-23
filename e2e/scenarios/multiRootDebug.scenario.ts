import { resolve } from "node:path";

import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// Folders `a` and `b` (shown as `backend`) both have a configuration `Run`; the workspace file has the compound `Both`
// of the two. The debugger is the Debug Demo extension.

const fixture = resolve(repoRoot, "e2e", "fixtures", "multiRootDebug");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-debug-demo");

export default defineScenario({
    name: "multi-root-debug",
    title: "Multi-root: Run and Debug lists the configurations of every folder, each runs in its folder",
    seedUserData: userData,
    open: [resolve(fixture, "multiRootDebug.code-workspace"), resolve(fixture, "b", "hello.c")],
    cols: 130,
    rows: 40,
    async run(editor) {
        await editor.waitForText((t) => t.includes("int main"));
        await editor.waitForReady();
        await palette(editor, "View: Show Run and Debug");
        // The folder of the open file; the default sidebar cuts the label.
        await editor.waitForText((t) => t.includes("Run (bac"));

        const dropdown = findTextCell(await editor.captureFrame(), "Run (bac");
        await editor.click(dropdown.x, dropdown.y);
        await editor.waitForText(
            (t) => t.includes("Run (a)") && t.includes("Run (backend)") && t.includes("Both (workspace)"),
        );
        await editor.capture("configurations-of-every-folder");
        await editor.sendKey("Escape");

        await editor.sendKey("F5");
        await editor.waitForText((t) => t.includes("Hello from ./run-in-b") && t.includes("in backend"));
        await editor.capture("run-of-backend");
        await editor.sendKey("Shift+F5");
        await editor.waitForText((t) => t.includes("dap:terminated"));

        await palette(editor, "Debug: Select and Start Debugging");
        await editor.waitForText((t) => /Both +workspace/u.test(t));
        await editor.sendText("Both");
        await editor.waitForText((t) => !/Run +backend/u.test(t));
        await editor.sendKey("Enter");
        // Both sessions are in CALL STACK; the toolbar names the focused one with its folder.
        await editor.waitForText((t) => t.split("PAUSED ON ENTRY").length === 3 && /Run \([ab]\)/u.test(t));
        await editor.capture("compound-of-two-folders");
    },
});
