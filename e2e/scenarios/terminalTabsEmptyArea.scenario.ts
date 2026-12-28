import { explorerTitle } from "../helpers/explorerTitle.ts";
import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, repoRoot } from "./framework.ts";

export default defineScenario({
    name: "terminal-tabs-empty-area",
    title: "Terminal tabs list: the menu of its empty area makes a terminal, picks a profile, hides the list",
    open: [repoRoot],
    cols: 120,
    rows: 40,
    env: {
        SHELL: "/bin/bash",
        PS1: "diode$ ",
        PROMPT_COMMAND: "",
    },
    userKeybindings: [{ key: "f7", command: "workbench.action.terminal.new" }],
    // node-pty is Unix-only in the current packaging (as in terminal.scenario.ts).
    skipOn: ["win32", "darwin"],
    async run(editor) {
        await editor.waitForText((t) => t.includes(explorerTitle(repoRoot)));
        await editor.sendKey("F7");
        await editor.sendKey("F7");
        await editor.waitForNode("#terminalTab-2");

        const openMenu = async (tabs: number): Promise<void> => {
            const { box } = await editor.waitForNode("#terminalTabsList");
            const at = { button: "right", x: box.x + 3, y: box.y + tabs } as const;
            await editor.sendMouse({ action: "press", ...at });
            await editor.sendMouse({ action: "release", ...at });
            await editor.waitForText((t) => t.includes("Hide Tabs"));
        };
        const pick = async (label: string): Promise<void> => {
            const cell = findTextCell(await editor.captureFrame(), `│ ${label} `);
            if (cell === null) throw new Error(`"${label}" is not on screen`);
            await editor.click(cell.x + 3, cell.y);
        };

        // Right below the second tab.
        await openMenu(2);
        await editor.capture("the menu below the last tab");
        await pick("New Terminal");
        await editor.waitForNode("#terminalTab-3");
        await editor.capture("a third terminal");

        await openMenu(3);
        await pick("New Terminal With Profile...");
        await editor.waitForText((t) => t.includes("Select the terminal profile to create"));
        await editor.capture("the profile picker");
        await editor.sendKey("Escape");
        await editor.waitForText((t) => !t.includes("Select the terminal profile to create"));

        await openMenu(3);
        await pick("Hide Tabs");
        await editor.waitForText((t) => t.includes("3: bash"));
        await editor.capture("no list, a dropdown in the title");
    },
});
