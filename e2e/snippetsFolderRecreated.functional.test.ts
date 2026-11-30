import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { beforeAll, describe, it } from "vitest";

import type { HeadlessApp } from "./helpers/appSession.ts";
import { getBinaryPath } from "./helpers/buildOnce.ts";
import { frameToText } from "./helpers/frame.ts";
import { useHeadlessApp } from "./helpers/useApp.ts";
import { waitUntil } from "./helpers/waitFor.ts";

// #1297: snippet files are picked up without a restart, also when their folder is deleted and created again
// (a `git checkout` / `git clean` of `.diode/`, a reset of the user's `snippets/`). Deleting the folder
// correctly drops its snippets; files written into the folder once it is back must be suggested again.

const SETTINGS = { "diode.lsp.typescript.enabled": false };

function snippetsFile(prefix: string): string {
    return JSON.stringify({ [`Snippet ${prefix}`]: { prefix, body: `${prefix}();` } });
}

/** Retypes `prefix` on a fresh line and asks for suggestions until `prefix` shows in the popup. */
async function waitForSuggested(app: HeadlessApp, prefix: string, timeoutMs = 20_000): Promise<void> {
    const { session } = app;
    await waitUntil(
        async () => {
            await session.key("Escape");
            await session.key("Ctrl+End");
            await session.key("Enter");
            await session.text(prefix.slice(0, 4));
            await session.executeCommand("editor.action.triggerSuggest");
            const popup = await session.node("#suggestWidget");
            return popup !== null && frameToText(await session.captureFrame()).includes(prefix);
        },
        (seen) => seen,
        { timeoutMs, intervalMs: 500 },
    );
}

async function waitForGone(app: HeadlessApp, prefix: string): Promise<void> {
    const { session } = app;
    await waitUntil(
        async () => {
            await session.key("Escape");
            await session.key("Ctrl+End");
            await session.key("Enter");
            await session.text(prefix.slice(0, 4));
            await session.executeCommand("editor.action.triggerSuggest");
            return frameToText(await session.captureFrame()).includes(prefix);
        },
        (seen) => !seen,
        { timeoutMs: 20_000, intervalMs: 500 },
    );
}

// Linux only: the tree watcher is the native one there (docs/TODO/E2E.md).
describe.skipIf(process.platform === "win32" || process.platform === "darwin")(
    "Snippets: a snippets folder deleted and created again",
    () => {
        beforeAll(async () => {
            await getBinaryPath();
        }, 300_000);

        it("workspace `.diode/` recreated with a file: its snippet is suggested", { timeout: 180_000 }, async () => {
            const app = await useHeadlessApp({
                files: { "a.ts": "const x = 1;\n", ".diode/first.code-snippets": snippetsFile("firstsnip") },
                settings: SETTINGS,
                open: [".", "a.ts"],
                cols: 100,
                rows: 30,
            });
            await app.session.waitForText((text) => text.includes("const x = 1;"));
            await app.session.waitForReady();
            await waitForSuggested(app, "firstsnip");

            const dotDiode = join(app.env.workspaceDir, ".diode");
            await rm(dotDiode, { recursive: true });
            await waitForGone(app, "firstsnip");

            await mkdir(dotDiode);
            await writeFile(join(dotDiode, "again.code-snippets"), snippetsFile("againsnip"));
            await waitForSuggested(app, "againsnip");
        });

        it("user `snippets/` recreated with a file: its snippet is suggested", { timeout: 180_000 }, async () => {
            const app = await useHeadlessApp({
                files: { "a.ts": "const x = 1;\n" },
                settings: SETTINGS,
                open: ["a.ts"],
                cols: 100,
                rows: 30,
            });
            await app.session.waitForText((text) => text.includes("const x = 1;"));
            await app.session.waitForReady();
            const home = join(app.env.userDataDir, "user-data", "User", "snippets");
            await writeFile(join(home, "typescript.json"), snippetsFile("firstsnip"));
            await waitForSuggested(app, "firstsnip");

            await rm(home, { recursive: true });
            await waitForGone(app, "firstsnip");

            await mkdir(home);
            await writeFile(join(home, "typescript.json"), snippetsFile("againsnip"));
            await waitForSuggested(app, "againsnip");
        });
    },
);
