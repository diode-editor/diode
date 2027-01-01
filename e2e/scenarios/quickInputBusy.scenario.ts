import { resolve } from "node:path";

import { SPINNER_FRAMES } from "../../src/vs/platform/progress/common/progressService.ts";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// A wizard of an extension that works: `busy` shows a spinner in the field while the items load, `enabled = false`
// dims the next step and ignores the keys while it saves; then the same step goes on with the text it had.

const sampleFile = resolve(repoRoot, "e2e", "fixtures", "sample.ts");
const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-quick-input-probe");

const spins = (screen: string, text: string): boolean =>
    new RegExp(`${text}.*[${SPINNER_FRAMES.join("")}]`, "u").test(screen);

export default defineScenario({
    name: "quick-input-busy",
    title: "A busy quick input has a spinner, a disabled one ignores the keys",
    seedUserData: userData,
    open: [repoRoot, sampleFile],
    cols: 100,
    rows: 30,
    // Linux only: the extension host subprocess is flaky on Windows.
    skipOn: ["win32"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("Diode Probe"), { timeoutMs: 30000 });
        await palette(editor, "Save Remote");
        await editor.waitForText((t) => spins(t, "Loading remotes"), { timeoutMs: 20000 });
        await editor.capture("loading");
        await editor.waitForText((t) => t.includes("Pick a remote") && t.includes("upstream"));
        await editor.capture("loaded");

        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Alias for origin"));
        await editor.sendText("home");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Saving, please wait"));
        await editor.sendText("LOST");
        await editor.sendKey("Backspace");
        await editor.waitForText((t) => spins(t, "home"));
        await editor.capture("saving");

        await editor.waitForText((t) => t.includes("Saved home, edit it"), { timeoutMs: 20000 });
        await editor.sendText("2");
        await editor.waitForText((t) => t.includes("home2"));
        await editor.capture("saved");
        await editor.sendKey("Escape");
        await editor.waitForText((t) => t.includes("Alias: home2"), { timeoutMs: 20000 });
    },
});
