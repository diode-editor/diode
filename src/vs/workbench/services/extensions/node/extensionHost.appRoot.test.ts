import { createRequire } from "node:module";
import * as path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { createExtensionTestHarness } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { NULL_STATE_SERVICE } from "../../../../platform/state/common/nullStateService.ts";
import { ExtensionStatusBarAdapter } from "../../../api/browser/extensionStatusBarAdapter.ts";
import { StatusBarService } from "../../statusbar/common/statusBarService.ts";

import { loadAppRoot } from "./loadAppRoot.ts";

/** The project's TypeScript: in dev the app root links `node_modules/typescript`. */
const TYPESCRIPT_VERSION = (createRequire(import.meta.url)("typescript/package.json") as { version: string }).version;

/** The same probe as the binary's e2e (`sea-extensions.test.ts`); here the app root is the dev symlink layout. */
const PROBE_MAIN = path.resolve(
    import.meta.dirname,
    "../../../../../../e2e/fixtures/user-data-with-app-root/extensions/app-root-probe/extension.js",
);

describe("ExtensionHost — env.appRoot (subprocess, from sources)", () => {
    it("activate() finds rg (Todo Tree) and TypeScript (Astro, Volar) at VS Code's paths under appRoot", async () => {
        const bar = new StatusBarService(NULL_STATE_SERVICE);
        const harness = await createExtensionTestHarness({
            extensions: [
                {
                    id: "test.app-root-probe",
                    manifest: { name: "app-root-probe", publisher: "test", version: "0.0.1" },
                    mainPath: PROBE_MAIN,
                    activationEvents: ["*"],
                },
            ],
            statusBarItemSink: new ExtensionStatusBarAdapter(bar, {
                execute: () => Promise.resolve(undefined),
                holdInputUntil: () => undefined,
                listCommandIds: () => [],
                registerProxy: () => ({ dispose: () => undefined }),
            }),
        });
        try {
            await vi.waitFor(() => {
                expect(bar.entries().map((e) => e.text)).toContain("appRoot-ok");
            });
            expect(await harness.commandRegistry.execute("test.appRoot.probe")).toStrictEqual({
                appRoot: loadAppRoot(),
                found: true,
                typescriptVersion: TYPESCRIPT_VERSION,
            });
        } finally {
            await harness.dispose();
        }
    });
});
