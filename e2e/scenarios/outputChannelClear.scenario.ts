import { resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// The output-clear-demo extension writes three lines to its channel "X" and one to "Y" on activation; its
// commands call `x.show()`, `y.show()`, `x.clear()`, `x.appendLine("next")`, `x.replace("only")` and `x.hide()`.

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-output-clear");
const notesFile = resolve(repoRoot, "e2e", "fixtures", "activationOnCommand", "notes.txt");

export default defineScenario({
    name: "output-channel-clear",
    title: "OutputChannel: clear empties the panel, replace leaves only the value, hide closes Output on this channel",
    seedUserData: userData,
    open: [notesFile],
    cols: 120,
    rows: 32,
    async run(editor) {
        await editor.waitForReady();
        await palette(editor, "Output Demo: Show X");
        await editor.waitForText((t) => t.includes("line one") && t.includes("line three"));
        await editor.capture("three-lines");

        await palette(editor, "Output Demo: Clear X");
        await editor.waitForText((t) => !t.includes("line one") && !t.includes("line three"));
        await palette(editor, "Output Demo: Append Next");
        await editor.waitForText((t) => t.includes("[info] next"));
        await editor.capture("cleared-then-next");

        await palette(editor, "Output Demo: Replace X");
        await editor.waitForText((t) => t.includes("[info] only") && !t.includes("[info] next"));
        await editor.capture("replaced");

        await palette(editor, "Output Demo: Show Y");
        await editor.waitForText((t) => t.includes("other channel"));
        await palette(editor, "Output Demo: Hide X");
        // Nothing to wait for when nothing happens: give the notification time to arrive, then Y must still be there.
        await new Promise((done) => setTimeout(done, 1000));
        await editor.waitForText((t) => t.includes("other channel"), { timeoutMs: 1000 });

        await palette(editor, "Output Demo: Show X");
        await editor.waitForText((t) => t.includes("[info] only"));
        await palette(editor, "Output Demo: Hide X");
        await editor.waitForText((t) => !t.includes("[info] only"));
        await editor.capture("hidden");
    },
});
