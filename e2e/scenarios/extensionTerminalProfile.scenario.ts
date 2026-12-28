import { resolve } from "node:path";

import { findTextCell } from "../helpers/frame.ts";

import type { ScenarioDriver } from "./framework.ts";
import { defineScenario, repoRoot } from "./framework.ts";

// The terminal-profile-demo extension declares a profile in `contributes.terminal.profiles` and registers its
// provider on activation; it shows `profile:activated` in the status bar once it runs.

const sampleFile = resolve(repoRoot, "AGENTS.md");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-terminal-profile");

async function runCommand(editor: ScenarioDriver, title: string): Promise<void> {
    await editor.sendKey("F1");
    await editor.waitForNode("#quickInput");
    await editor.sendText(title);
    await editor.waitForText((t) => t.includes(title));
    await editor.sendKey("Enter");
}

export default defineScenario({
    name: "extension-terminal-profile",
    title: "Extension terminal profiles: Create New Terminal (With Profile) and the arrow at the + open a contributed profile",
    seedUserData: userData,
    open: [sampleFile],
    cols: 120,
    rows: 30,
    async run(editor) {
        await editor.waitForText((t) => t.includes("Ln 1"), { timeoutMs: 20_000 });

        await runCommand(editor, "Terminal: Create New Terminal (With Profile)");
        await editor.waitForText(
            (t) => t.includes("Select the terminal profile to create") && t.includes("Echo Profile Terminal"),
        );
        // Listed from the manifest alone: the extension has not started yet.
        await editor.waitForText((t) => t.includes("contributed") && !t.includes("profile:activated"));
        await editor.capture("picker");

        await editor.sendText("Echo");
        await editor.sendKey("Enter");
        await editor.waitForText(
            (t) => t.includes("hello from the profile terminal") && t.includes("profile:activated"),
            {
                timeoutMs: 15_000,
            },
        );
        await editor.sendText("typed");
        await editor.waitForText((t) => t.includes("typed"));
        await editor.capture("profile-terminal");

        const click = async (text: string): Promise<void> => {
            const cell = findTextCell(await editor.captureFrame(), text);
            if (cell === null) throw new Error(`"${text}" is not on screen`);
            await editor.click(cell.x + text.length - 1, cell.y);
        };
        await click("▾");
        await editor.waitForText((t) => t.includes("(Default)") && t.includes("Configure Terminal Settings"));
        await editor.capture("the arrow at the +: the default shell, the extension's profile, settings and tasks");
        // With the popup's border: the title of the panel says the name too.
        await click("│ Echo Profile");
        // The tab list, shown for two terminals, cuts the name off.
        await editor.waitForText((t) => !t.includes("(Default)") && t.split("Echo Profile").length === 3);
        await editor.capture("a second terminal of the profile, from the arrow");
    },
});
