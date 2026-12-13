import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");

/** The commands vim runs for `Ctrl+W h`, here from the palette between two groups and into the Explorer (#1387). */
export default defineScenario({
    name: "navigate-views",
    title: "View: Navigate to the View on the Left — from the right group to the left one, then into the Explorer",
    open: [repoRoot, sampleFile],
    cols: 140,
    rows: 28,
    async run(editor) {
        await editor.waitForText((t) => t.includes("return greeting"));

        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("View: Split Editor Right");
        await editor.waitForText((t) => t.includes("Split Editor Right"));
        await editor.sendKey("Enter");
        // The right group gets another file, so a typed line shows which group has the keyboard.
        await editor.sendKey("Ctrl+P");
        await editor.sendText("gutterWidthFolding.ts");
        await editor.waitForText((t) => t.includes("gutterWidthFolding.ts"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("return greeting") && t.split("gutterWidthFolding.ts").length > 2);
        await editor.capture("two-groups");

        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Navigate to the View on the Left");
        await editor.waitForText((t) => t.includes("View: Navigate to the View on the Left"));
        await editor.capture("palette");
        await editor.sendKey("Enter");
        await editor.sendText("// typed in the left group");
        // Only the left group shows sample.ts: the line on screen is proof the keyboard moved there.
        await editor.waitForText((t) => t.includes("// typed in the left group"));
        await editor.capture("left-group");

        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Navigate to the View on the Left");
        await editor.waitForText((t) => t.includes("View: Navigate to the View on the Left"));
        await editor.sendKey("Enter");
        await editor.capture("explorer");
    },
});
