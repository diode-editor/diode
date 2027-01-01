import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// Buttons of an extension's quick pick items: on the active row and under the mouse. A pin is a toggle; a click on ✕
// removes the item, the picker stays and the next item comes under the mouse. A button under the mouse shows its tooltip
// after workbench.hover.delay.

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-quick-input-probe");

export default defineScenario({
    name: "quick-pick-item-buttons",
    title: "Quick pick item buttons from an extension: remove and pin",
    seedUserData: userData,
    open: [repoRoot, sampleFile],
    cols: 100,
    rows: 30,
    // Linux only: the extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("Diode Probe"), { timeoutMs: 30000 });
        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Probe: Recent");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("┤ Recent ├") && t.includes("c.ts"), { timeoutMs: 20000 });
        await editor.capture("active-row");

        const { box } = await editor.waitForNode("#quickInput");
        // Border, query, separator; each button is three columns wide, at the right border.
        const secondRow = box.y + 4;
        const remove = box.x + box.width - 3;
        const pin = remove - 3;
        await editor.sendMouse({ action: "move", x: pin, y: secondRow });
        await editor.waitForText((t) => t.includes("│ Pin"));
        await editor.capture("pin-tooltip");
        await editor.sendMouse({ action: "move", x: remove, y: secondRow });
        await editor.waitForText((t) => t.includes("│ Remove"));
        await editor.capture("remove-tooltip");
        await editor.click(pin, secondRow);
        await editor.waitForText((t) => t.includes("Pinned b.ts: true"));
        await editor.capture("pinned");
        await editor.click(remove, secondRow);
        await editor.waitForText((t) => t.includes("Removed b.ts"));
        await editor.capture("removed");
        await editor.click(remove, secondRow);
        await editor.waitForText((t) => t.includes("Removed c.ts") && t.includes("┤ Recent ├"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Opened a.ts"));
    },
});
