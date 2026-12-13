import { resolve } from "node:path";

import type { ScenarioDriver } from "./framework.ts";
import { defineScenario, repoRoot } from "./framework.ts";


// Markdown rather than .ts, and no workspace folder: otherwise the SCM
// segments and the tsserver startup spinner share the bar, and its layout
// drifts during the scenario.
const sampleFile = resolve(repoRoot, "AGENTS.md");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-status-bar-demo");

const DEMO = "#statusBarItem-extensions-test-status-bar-demo-status-bar-demo";
const EDGE = "#statusBarItem-extensions-test-status-bar-demo-status-bar-demo-edge";

async function hoverNode(editor: ScenarioDriver, selector: string): Promise<void> {
    const node = await editor.waitForNode(selector);
    await editor.sendMouse({ action: "move", button: "none", x: node.box.x + 1, y: node.box.y });
}

async function runCommand(editor: ScenarioDriver, title: string): Promise<void> {
    await editor.sendKey("F1");
    await editor.waitForNode("#quickInput");
    await editor.sendText(title);
    await editor.sendKey("Enter");
}

export default defineScenario({
    name: "status-bar-extension",
    title: "Status bar item contributed by an extension",
    seedUserData: userData,
    open: [sampleFile],
    cols: 120,
    rows: 24,
    // Linux only: the extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForNode(DEMO, { timeoutMs: 20_000 });
        await editor.capture("item");

        // The tooltip: the mouse rests on the item, the popup opens above it after workbench.hover.delay.
        await runCommand(editor, "Status Bar Demo: Set Markdown Tooltip");
        await hoverNode(editor, DEMO);
        await editor.waitForNode("#statusBarHover", { timeoutMs: 5000 });
        await editor.waitForText((t) => t.includes("Demo markdown tooltip") && t.includes("Click to count"), {
            timeoutMs: 5000,
        });
        await editor.capture("tooltip");
        // An unbound key closes it.
        await editor.sendKey("Escape");
        await editor.waitForText((t) => !t.includes("Demo markdown tooltip"), { timeoutMs: 5000 });

        // A trusted command link: the popup lets the mouse onto it, a click on the link runs the command.
        await runCommand(editor, "Status Bar Demo: Set Link Tooltip");
        await hoverNode(editor, DEMO);
        const popup = await editor.waitForNode("#statusBarHover", { timeoutMs: 5000 });
        await editor.waitForText((t) => t.includes("Run · Docs"), { timeoutMs: 5000 });
        // Up across the bottom border onto `Run`, the first label of the first row.
        const bottom = popup.box.y + popup.box.height - 1;
        await editor.sendMouse({ action: "move", button: "none", x: popup.box.x + 2, y: bottom });
        await editor.sendMouse({ action: "move", button: "none", x: popup.box.x + 2, y: popup.box.y + 1 });
        await editor.capture("tooltip-link");
        await editor.click(popup.box.x + 2, popup.box.y + 1);
        await editor.waitForText((t) => t.includes("Demo · link ran"), { timeoutMs: 5000 });
        await editor.sendMouse({ action: "move", button: "none", x: 10, y: 5 });
        await editor.waitForText((t) => !t.includes("Run · Docs"), { timeoutMs: 5000 });

        await runCommand(editor, "Status Bar Demo: Create Edge");
        await editor.waitForNode(EDGE, { timeoutMs: 5000 });
        await hoverNode(editor, EDGE);
        await editor.waitForText((t) => t.includes("Edge item tooltip"), { timeoutMs: 5000 });
        await editor.capture("tooltip-right-edge");
        await editor.sendMouse({ action: "move", button: "none", x: 10, y: 5 });
        await editor.waitForText((t) => !t.includes("Edge item tooltip"), { timeoutMs: 5000 });

        // clickNode, not coordinates from `item`: bar segments move when their neighbours change width.
        await editor.clickNode(DEMO);
        await editor.waitForText((t) => t.includes("Demo · clicked 1"), { timeoutMs: 5000 });
        await editor.capture("clicked");

        await runCommand(editor, "Status Bar Demo: Create Left Pair");
        await editor.waitForText((t) => t.includes("L-high") && t.includes("L-low"), { timeoutMs: 5000 });
        await editor.capture("left-pair");

        await runCommand(editor, "Status Bar Demo: Long Text");
        await editor.waitForText((t) => t.includes("Long Long") && t.includes("…"), { timeoutMs: 5000 });
        await editor.capture("truncated");

        await runCommand(editor, "Status Bar Demo: Dispose");
        await editor.waitForText((t) => !t.includes("Long Long"), { timeoutMs: 5000 });
        await editor.capture("disposed");
    },
});
