import { resolve } from "node:path";

import { codicon } from "../../src/vs/base/common/codicons.ts";
import type { ScenarioDriver } from "./framework.ts";
import { defineScenario, repoRoot } from "./framework.ts";

// `createTerminal({ iconPath, color })`: the icon and its color on the panel's tabs and on an editor tab.

const sampleFile = resolve(repoRoot, "AGENTS.md");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-terminal-demo");

const SHELL = codicon("terminal").nerdFont;
const TOOLS = codicon("tools").nerdFont;
const BEAKER = codicon("beaker").nerdFont;

async function runCommand(editor: ScenarioDriver, title: string): Promise<void> {
    await editor.sendKey("F1");
    await editor.waitForNode("#quickInput");
    await editor.sendText(title);
    await editor.waitForText((t) => t.includes(title));
    await editor.sendKey("Enter");
}

export default defineScenario({
    name: "terminal-icons",
    title: "Extension terminals with their own icon and color: tabs list and an editor tab",
    seedUserData: userData,
    open: [sampleFile],
    cols: 120,
    rows: 30,
    env: { SHELL: "/bin/bash" },
    // Real shell.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("act:-"), { timeoutMs: 20_000 });

        await runCommand(editor, "Terminal: Create New Terminal");
        await runCommand(editor, "Terminal Demo: Icons and Colors");
        await editor.waitForText(
            (t) => t.includes(`${SHELL} bash`) && t.includes(`${BEAKER} REPL`) && t.includes(`${TOOLS} Build`),
            { timeoutMs: 15_000 },
        );
        await editor.capture("tabs-list");

        await runCommand(editor, "Terminal: Move Terminal into Editor Area");
        await editor.waitForText((t) => t.includes(`${TOOLS} Build ×`));
        await editor.capture("editor-tab");
    },
});
