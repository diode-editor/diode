import { resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// The output-clear-demo extension's "Start Build" clears its plain channel "X", appends `Compiling...` without a
// newline and shows the channel; "Finish Build" appends ` done`, then `appendLine("")` and `appendLine("2 errors")`.

const userData = resolve(repoRoot, "e2e", "fixtures", "user-data-with-output-clear");
const notesFile = resolve(repoRoot, "e2e", "fixtures", "activationOnCommand", "notes.txt");

export default defineScenario({
    name: "output-channel-plain-text",
    title: "OutputChannel: a plain channel shows the text as written, append continues the line at once",
    seedUserData: userData,
    open: [notesFile],
    cols: 120,
    rows: 32,
    async run(editor) {
        await editor.waitForReady();
        await palette(editor, "Output Demo: Start Build");
        await editor.waitForText((t) => /│\s+1\s+Compiling\.\.\.\s+│/.test(t));
        await editor.capture("half-line");

        await palette(editor, "Output Demo: Finish Build");
        await editor.waitForText((t) => /│\s+1\s+Compiling\.\.\. done\s+│/.test(t) && /│\s+2\s+2 errors\s+│/.test(t));
        if ((await editor.getOutput("X")) !== "Compiling... done\n2 errors\n")
            throw new Error("the plain channel is not the text as written");
        await editor.capture("done");
    },
});
