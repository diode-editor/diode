import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineScenario, palette } from "./framework.ts";

const sampleDir = mkdtempSync(join(tmpdir(), "diode-several-folders-"));
const QUESTION = "Do you want to save your workspace configuration as a file?";

/** Both roots with their files, in the order of the arguments. */
const hasRoots = (text: string): boolean => /web[^]*app\.ts[^]*api[^]*server\.py/u.test(text);

export default defineScenario({
    name: "leave-untitled-workspace",
    title: "Several folders on the command line open together; Quit asks before the set is lost, Reload does not",
    open: [join(sampleDir, "web"), join(sampleDir, "web", "app.ts"), join(sampleDir, "api")],
    cols: 120,
    rows: 26,
    prepare() {
        for (const [folder, file, text] of [
            ["web", "app.ts", "export const shop = 1;\n"],
            ["api", "server.py", ""],
        ]) {
            mkdirSync(join(sampleDir, folder), { recursive: true });
            writeFileSync(join(sampleDir, folder, file), text);
        }
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => hasRoots(t) && t.includes("export const shop"));
        await editor.waitForReady();
        await editor.capture("opened");

        await editor.sendKey("Ctrl+Q");
        await editor.waitForText((t) => t.includes(QUESTION));
        await editor.capture("question");
        await editor.sendKey("Escape");
        await editor.waitForText((t) => !t.includes(QUESTION) && hasRoots(t));

        // The reloading window takes its socket along: the key gets no answer (docs/TESTING.md).
        await palette(editor, "Reload Window").catch(() => undefined);
        await editor.reconnect();
        await editor.waitForReady();
        await editor.waitForText((t) => hasRoots(t) && t.includes("export const shop") && !t.includes(QUESTION));
        await editor.sendKey("Ctrl+Q");
        await editor.waitForText((t) => t.includes(QUESTION));
        await editor.sendKey("Escape");
        await editor.waitForText((t) => !t.includes(QUESTION));
    },
});
