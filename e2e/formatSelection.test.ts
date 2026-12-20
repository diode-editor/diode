import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { getBinaryPath } from "./helpers/buildOnce.ts";
import { frameToText } from "./helpers/frame.ts";
import { useHeadlessApp } from "./helpers/useApp.ts";
import { waitUntil } from "./helpers/waitFor.ts";

/** Format Selection over several selections from the stock `typescript-language-server` in the SEA binary (#1438). */

const require_ = createRequire(import.meta.url);
const SAMPLE = readFileSync(resolve(import.meta.dirname, "fixtures", "formatSelectionSample", "main.ts"), "utf8");

const UNDERCURL = 8;

// Linux only: extension host + a spawned language server (docs/TODO/E2E.md).
describe.skipIf(process.platform === "win32" || process.platform === "darwin")(
    "SEA binary — Format Selection over every selection",
    () => {
        beforeAll(async () => {
            await getBinaryPath();
        }, 300_000);

        it(
            "two separate selections are both formatted, the lines between stay as they were",
            { timeout: 240_000 },
            async () => {
                const { session } = await useHeadlessApp({
                    files: {
                        "tsconfig.json": JSON.stringify({ compilerOptions: { strict: true } }),
                        "main.ts": SAMPLE,
                    },
                    settings: {
                        "diode.lsp.typescript.serverPath": require_.resolve("typescript-language-server/lib/cli.mjs"),
                        "diode.lsp.typescript.tsserverPath": require_.resolve("typescript/lib/tsserver.js"),
                    },
                    open: ["main.ts"],
                });
                await session.waitForNode("EditorElement");
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & UNDERCURL) !== 0),
                    { describe: "undercurl squiggle from tsserver", timeoutMs: 120_000, intervalMs: 500 },
                );

                // The first `return  [1,2];` line, then Ctrl+D adds the identical line in `second`.
                await session.key("ArrowDown");
                await session.key("Home");
                await session.key("Shift+End");
                await session.key("Ctrl+D");
                await waitUntil(
                    () => session.captureFrame(),
                    (f) => frameToText(f).includes("(2 selections)"),
                    { describe: "two selections", timeoutMs: 10_000, intervalMs: 100 },
                );

                // Through the palette: on pc Ctrl+K Ctrl+F is taken by Go Forward (the collision table in docs/arch/workbench/Commands.md).
                await session.key("F1");
                await session.waitForNode("#quickInput");
                await session.text("Format Selection");
                await session.waitForText((t) => t.includes("Format Selection"));
                await session.key("Enter");
                const frame = await waitUntil(
                    () => session.captureFrame(),
                    (f) => !frameToText(f).includes("return  [1,2];"),
                    { describe: "both selections formatted", timeoutMs: 60_000, intervalMs: 500 },
                );

                const lines = frameToText(frame).split("\n");
                expect(lines.filter((line) => line.includes("return [1, 2];"))).toHaveLength(2);
                // Not selected: left exactly as it was.
                expect(lines.some((line) => line.includes("let  keep  =  [3,4];"))).toBe(true);
                expect(lines.some((line) => line.includes('const  oops :  number  =  "x";'))).toBe(true);
            },
        );
    },
);
