import { resolve } from "node:path";

import { defineScenario, repoRoot } from "./framework.ts";

// Buttons of an extension's quick pick in every location: Back and Refresh in the title, a toggle at the end of the
// field, a button with an image (shown by its tooltip) right of it. A click reaches the extension, the picker stays.

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-quick-input-probe");

export default defineScenario({
    name: "quick-input-buttons",
    title: "Quick input buttons from an extension: title, field and toggle",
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
        await editor.sendText("Probe: Buttons");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("← Symbols") && t.includes("Show all"), { timeoutMs: 20000 });
        await editor.capture("buttons");

        const [title, input, inline] = ["title", "input", "inline"].map((id) => `#quickInput-${id}-buttons`);
        await editor.clickNode(title);
        await editor.waitForText((t) => t.includes("Button: Refresh"));
        await editor.clickNode(inline);
        await editor.waitForText((t) => t.includes("Button: Show all"));
        await editor.clickNode(input);
        await editor.waitForText((t) => t.includes("Button: true") && t.includes("← Symbols"));
        await editor.capture("toggle-on");
        await editor.clickNode(input);
        await editor.waitForText((t) => t.includes("Button: false"));
    },
});
