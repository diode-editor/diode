import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";

import { defineScenario, palette } from "./framework.ts";

// Both files have an implicit `any`: an error under the `strict` of `api`, not in `web`.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-multi-root-ts-"));
const inWorkspace = (...names: string[]): string => join(sampleDir, ...names);

/** The code of the error: without `strict` there is a hint with the same words. */
const IMPLICIT_ANY = "typescript(7006)";
const ofFolder = (folder: string): string => `'"${folder}"'`;

export default defineScenario({
    name: "multi-root-typescript",
    title: "Multi-root: the built-in TypeScript follows the folders added to and removed from the window",
    open: [inWorkspace("shop.code-workspace"), inWorkspace("web", "app.ts"), inWorkspace("api", "server.ts")],
    cols: 120,
    rows: 28,
    // The TypeScript server does not start on Windows (#1490); e2e turns the extension off there.
    skipOn: ["win32"],
    prepare() {
        writeFileSync(inWorkspace("shop.code-workspace"), '{ "folders": [{ "path": "web" }] }\n');
        for (const [folder, file, strict] of [
            ["web", "app.ts", false],
            ["api", "server.ts", true],
        ] as const) {
            mkdirSync(inWorkspace(folder));
            writeFileSync(inWorkspace(folder, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict } }));
            // The literal type names the folder in the message.
            writeFileSync(
                inWorkspace(folder, file),
                `export const same = (x) => x;\nexport const n: "${folder}" = 1;\n`,
            );
        }
        return Promise.resolve();
    },
    async run(editor) {
        const slow = { timeoutMs: 60_000 };
        await editor.waitForReady();
        await palette(editor, "View: Toggle Problems");
        await palette(editor, "Workspaces: Add Folder to Workspace...");
        await editor.waitForText((t) => t.includes("Add Folder to Workspace") && !t.includes("Workspaces: Add"));
        await editor.sendKey("Ctrl+A");
        await editor.sendText(inWorkspace("api") + sep);
        await editor.sendKey("Enter");
        // The errors of the open `server.ts` come before its folder does: the second folder in the tree is the sign.
        await editor.waitForText((t) => t.split("tsconfig").length === 3, slow);
        await editor.waitForText(
            (t) => [IMPLICIT_ANY, ofFolder("web"), ofFolder("api")].every((message) => t.includes(message)),
            slow,
        );
        await editor.capture("added");

        await palette(editor, "Workspaces: Remove Folder from Workspace...");
        await editor.waitForText((t) => !t.includes("Workspaces: Remove Folder"));
        await editor.sendText("api");
        await editor.sendKey("Enter");
        // The tab of the file stays.
        await editor.waitForText(
            (t) => !t.includes(IMPLICIT_ANY) && t.includes(ofFolder("web")) && t.includes("server.ts"),
            slow,
        );
        await editor.capture("removed");
    },
});
