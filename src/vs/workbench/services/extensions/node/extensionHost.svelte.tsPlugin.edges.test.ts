import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { MARKETPLACE_OFFLINE } from "../../../../../TestUtils/marketplaceEnv.ts";
import { type IInstalledSvelte, installSvelte } from "../../../../../TestUtils/svelteFixture.ts";
import { withSvelteAndTypescript } from "../../../../../TestUtils/svelteTypescriptSession.ts";
import { buildTypescriptLspExtension, BUNDLED_TYPESCRIPT } from "../../../../../TestUtils/typescriptLspFixture.ts";

// Edges of the Svelte TS plugin from the user's side: how fast they answer, which file they open first.

const TIMEOUT = { timeout: 240_000 };

const BUNDLED = { diode: { lsp: { typescript: BUNDLED_TYPESCRIPT } } };
const ENABLED = { ...BUNDLED, svelte: { "enable-ts-plugin": true, "ask-to-enable-ts-plugin": false } };

let installed: IInstalledSvelte;

describe.skipIf(MARKETPLACE_OFFLINE)("ExtensionHost — Svelte TS plugin, user-side edges", () => {
    beforeAll(async () => {
        await buildTypescriptLspExtension();
        installed = await installSvelte();
    }, 180_000);

    afterAll(() => {
        installed.dispose();
    });

    it("Enable clicked as soon as Svelte asks, while TypeScript is still starting, turns the plugin on", TIMEOUT, () =>
        withSvelteAndTypescript(installed, BUNDLED, "App.svelte", async (session) => {
            // A user clicks the toast the moment it shows: no waiting for the TS server.
            await session.answer("Enable");
            session.open("main.ts");
            await session.untilProps(true);
        }),
    );

    it("enabled in settings, a .svelte file opened first: the .ts file opened next sees the props", TIMEOUT, () =>
        withSvelteAndTypescript(installed, ENABLED, "App.svelte", async (session) => {
            session.open("main.ts");
            await session.untilProps(true);
        }),
    );

    it("quick toggles of the setting: the last value wins", TIMEOUT, () =>
        withSvelteAndTypescript(installed, ENABLED, "main.ts", async (session) => {
            await session.untilProps(true);
            const config = session.harness.extensionConfiguration;
            await config.updateValue("svelte.enable-ts-plugin", false);
            await config.updateValue("svelte.enable-ts-plugin", true);
            await config.updateValue("svelte.enable-ts-plugin", false);
            await session.untilProps(false);
            expect(session.starts()).toBe(1);
        }),
    );
});
