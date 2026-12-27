import { resolve } from "node:path";

import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, repoRoot, type ScenarioDriver } from "./framework.ts";

// `TreeView.badge` and `viewsContainers[].icon` (`view-badge`): the counts of the two Demo views add up next to the
// name in the sidebar title and in the container switcher, where the container has its icon; a panel container has
// the count on its tab; clearing the badges takes all of them away.

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-view-badge");

async function openSwitcher(editor: ScenarioDriver): Promise<void> {
    const cell = findTextCell(await editor.waitForText((t) => t.includes(" DEMO ")), "DEMO");
    if (cell === null) throw new Error("the DEMO title is not on screen");
    await editor.click(cell.x, cell.y);
    await editor.waitForText((t) => t.includes("Source Control"));
}

export default defineScenario({
    name: "view-badge",
    title: "View badges: the count on the sidebar title, in the container switcher with the container's icon, on a panel tab",
    seedUserData: userData,
    open: [repoRoot, sampleFile],
    cols: 120,
    rows: 32,
    // Extension host scenario: the CI safety net runs on Linux only (like extensionTreeView).
    skipOn: ["win32"],
    userKeybindings: [
        { key: "f6", command: "demo.runs.focus" },
        { key: "f7", command: "demo.items.focus" },
        { key: "f8", command: "demo.setBadges" },
        { key: "f9", command: "demo.clearBadges" },
    ],
    async run(editor) {
        await editor.waitForReady();
        await editor.sendKey("F6");
        await editor.waitForText((t) => t.includes("first run"));
        await editor.sendKey("F7");
        await editor.waitForText((t) => t.includes("first item") && t.includes("first review"));

        await editor.sendKey("F8");
        await editor.waitForText((t) => / DEMO \S+ {2}7 /u.test(t) && t.includes(" RUNS  1K+ "));
        await editor.capture("title-and-panel-tab");

        await openSwitcher(editor);
        await editor.waitForText((t) => /\S Demo +7 /u.test(t));
        await editor.capture("switcher");
        await editor.sendKey("Escape");

        await editor.sendKey("F9");
        await editor.waitForText((t) => t.includes(" DEMO ") && !/ DEMO \S+ {2}7 /u.test(t) && !t.includes("1K+"));
        await editor.capture("cleared");
    },
});
