import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineScenario, palette, repoRoot } from "./framework.ts";

// The `folder-update-demo` extension shows the folders it sees and the number of events its process got.
// The status bar cuts long texts, so its message is matched by the beginning.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-folder-update-demo-"));

export default defineScenario({
    name: "update-workspace-folders",
    title: "An extension adds, renames and removes workspace folders (workspace.updateWorkspaceFolders)",
    seedUserData: resolve(repoRoot, "e2e", "fixtures", "user-data-with-folder-update"),
    open: [join(sampleDir, "web")],
    cols: 130,
    rows: 26,
    prepare() {
        for (const [folder, file] of [
            ["web", "app.ts"],
            ["api", "server.py"],
        ]) {
            mkdirSync(join(sampleDir, folder), { recursive: true });
            writeFileSync(join(sampleDir, folder, file), "");
        }
        return Promise.resolve();
    },
    async run(editor) {
        const opts = { timeoutMs: 20_000 };
        await editor.waitForText((t) => t.includes("seen=web events=0") && t.includes("app.ts"), opts);

        // A folder window enters an untitled workspace: the extension starts again, no event.
        await palette(editor, "Folder Update Demo: Add the API");
        await editor.waitForText(
            (t) =>
                /web[^]*app\.ts[^]*api[^]*server\.py/u.test(t) &&
                t.includes("seen=web,api events=0") &&
                t.includes("Extension 'Folder Update Demo' added 1 folder to"),
            opts,
        );
        await editor.capture("added");

        // The first folder stays: the same process gets the event.
        await palette(editor, "Folder Update Demo: Rename the Last Folder");
        await editor.waitForText(
            (t) =>
                /app\.ts[^]*Backend[^]*server\.py/u.test(t) &&
                t.includes("seen=web,Backend events=1") &&
                t.includes("Extension 'Folder Update Demo' changed folders of"),
            opts,
        );
        await editor.capture("renamed");

        await palette(editor, "Folder Update Demo: Add a Remote Folder");
        await editor.waitForText(
            (t) => t.includes("Only local") && t.includes("seen=web,Backend events=1"),
            opts,
        );
        await editor.capture("failed");

        // Another first folder: a restart.
        await palette(editor, "Folder Update Demo: Remove the First Folder");
        await editor.waitForText((t) => t.includes("seen=Backend events=0") && !t.includes("app.ts"), opts);
        await editor.capture("removed");
    },
});
