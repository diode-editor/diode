import { resolve } from "node:path";

import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, repoRoot, type ScenarioDriver } from "./framework.ts";

// `TreeItem.checkboxState` in an extension's trees (`tree-checkboxes`): a click on the box or Space on the row toggles
// it, a parent and its children follow each other unless the view has `manageCheckboxStateManually`, and the
// extension hears every changed row in one event (its "Tree Checkboxes" output).

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-tree-checkboxes");

/** `column` 1 is the mark inside the box. */
async function clickText(editor: ScenarioDriver, needle: string, column = 1): Promise<void> {
    const frame = await editor.waitForText((t) => t.includes(needle));
    const cell = findTextCell(frame, needle);
    if (cell === null) throw new Error(`"${needle}" is not on screen`);
    await editor.click(cell.x + column, cell.y);
}

async function expectRows(editor: ScenarioDriver, ...rows: string[]): Promise<void> {
    await editor.waitForText((t) => rows.every((row) => t.includes(row)));
}

async function expectOutput(editor: ScenarioDriver, expected: readonly string[]): Promise<void> {
    const deadline = Date.now() + 10_000;
    for (;;) {
        const lines = (await editor.getOutput("Tree Checkboxes")).split("\n").filter((line) => line !== "");
        if (lines.join("|") === expected.join("|")) return;
        if (Date.now() > deadline) throw new Error(`output is ${lines.join("|")}, expected ${expected.join("|")}`);
        await new Promise((done) => setTimeout(done, 50));
    }
}

export default defineScenario({
    name: "extension-tree-checkboxes",
    title: "Extension tree checkboxes: a click and Space toggle, parents and children follow, a manual view changes one row",
    seedUserData: userData,
    open: [repoRoot, sampleFile],
    cols: 120,
    rows: 32,
    // Extension host scenario: the CI safety net runs on Linux only (like extensionTreeView).
    skipOn: ["win32"],
    userKeybindings: [{ key: "f7", command: "treeCheckboxes.cascade.focus" }],
    async run(editor) {
        await editor.waitForReady();
        await editor.sendKey("F7");
        await expectRows(editor, "[ ] parent", "[ ] a", "[ ] b", "[ ] m-parent");
        await editor.capture("unchecked");

        await clickText(editor, "[ ] a");
        await expectRows(editor, "[ ] parent", "[✓] a", "[ ] b");
        await expectOutput(editor, ["a: 1"]);
        await editor.capture("child-checked");

        await clickText(editor, "[ ] parent");
        await expectRows(editor, "[✓] parent", "[✓] a", "[✓] b");
        await expectOutput(editor, ["a: 1", "parent: 1, b: 1"]);
        await editor.capture("parent-checked");

        // Space on the cursor row: the click on the label puts the cursor there, a click on a box doesn't.
        await clickText(editor, "[✓] b", 4);
        await editor.sendKey("Space");
        await expectRows(editor, "[ ] parent", "[✓] a", "[ ] b");
        await expectOutput(editor, ["a: 1", "parent: 1, b: 1", "b: 0, parent: 0"]);
        await editor.capture("space-unchecked");

        await clickText(editor, "[ ] m-parent");
        await expectRows(editor, "[✓] m-parent", "[ ] m-a", "[ ] m-b");
        await expectOutput(editor, ["a: 1", "parent: 1, b: 1", "b: 0, parent: 0", "m-parent: 1"]);
        await editor.capture("manual");
    },
});
