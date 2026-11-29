import * as fs from "node:fs";
import * as path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CLIENT_CRASH_PATTERNS, until } from "../../../../../TestUtils/basedpyrightFixture.ts";
import { provideDefinitions, provideHovers, provideRename } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { MARKETPLACE_OFFLINE } from "../../../../../TestUtils/marketplaceEnv.ts";
import { type IInstalledSvelte, installSvelte } from "../../../../../TestUtils/svelteFixture.ts";
import {
    type ISvelteTypescriptSession,
    withSvelteAndTypescript,
} from "../../../../../TestUtils/svelteTypescriptSession.ts";
import {
    BUNDLED_TYPESCRIPT,
    buildTypescriptLspExtension,
    WORKSPACE_TYPESCRIPT,
} from "../../../../../TestUtils/typescriptLspFixture.ts";

// typescript-svelte-plugin of stock svelte.svelte-vscode in the built-in TypeScript: the extension contributes it
// (`contributes.typescriptServerPlugins`) and switches it with `_typescript.configurePlugin` by its
// `svelte.enable-ts-plugin` setting. The `.svelte` side is in `extensionHost.svelte.test.ts`.

const TIMEOUT = { timeout: 240_000 };

const BUNDLED = { diode: { lsp: { typescript: BUNDLED_TYPESCRIPT } } };
const ENABLED = { ...BUNDLED, svelte: { "enable-ts-plugin": true, "ask-to-enable-ts-plugin": false } };

let installed: IInstalledSvelte;

/** Neither client wrote an error: a failed plugin configuration goes to the TypeScript output. */
function expectCleanOutput(session: ISvelteTypescriptSession): void {
    expect(session.output.filter((line) => CLIENT_CRASH_PATTERNS.test(line) || /failed/i.test(line))).toEqual([]);
}

describe.skipIf(MARKETPLACE_OFFLINE)("ExtensionHost — the TypeScript plugin of stock svelte.svelte-vscode", () => {
    beforeAll(async () => {
        await buildTypescriptLspExtension();
        installed = await installSvelte();
    }, 180_000);

    afterAll(() => {
        installed.dispose();
    });

    it("enabled: completion and hover in a .ts file know the props of a component", TIMEOUT, () =>
        withSvelteAndTypescript(installed, ENABLED, "main.ts", async (session) => {
            await session.untilProps(true);
            const hovers = await provideHovers(session.harness, session.at("main.ts", "label:", 1));
            expect(hovers.flatMap((hover) => hover.contents).join("\n")).toContain("label: string");
            expectCleanOutput(session);
        }),
    );

    it("enabled: F12 on an imported component leads into the .svelte file", TIMEOUT, () =>
        withSvelteAndTypescript(installed, ENABLED, "main.ts", async (session) => {
            await session.untilProps(true);
            const found = await provideDefinitions(session.harness, session.at("main.ts", "new Button", 5));
            // Besides the component, tsserver also names the shim class it extends; VS Code lists both in a peek.
            expect(found.map(({ uri }) => uri)).toContain(session.uriOf("Button.svelte"));
        }),
    );

    it("enabled: rename of a prop in a .ts file renames the attribute in a .svelte file", TIMEOUT, () =>
        withSvelteAndTypescript(installed, ENABLED, "main.ts", async (session) => {
            await session.untilProps(true);
            const result = await provideRename(session.harness, session.at("main.ts", "label:", 1), "caption");
            expect(result).toEqual({ applied: true });
            expect(session.harness.group.getActiveEditor()?.getText()).toContain('props: { caption: "Save" }');
            const app = path.join(session.harness.tmpDir, "App.svelte");
            await until("App.svelte on the disk", () =>
                fs.readFileSync(app, "utf8").includes('<Button caption="Add" on:click={increment} />') ? true : null,
            );
        }),
    );

    it("off by default: the plugin is loaded and silent, nobody complains", TIMEOUT, () =>
        withSvelteAndTypescript(
            installed,
            { ...BUNDLED, svelte: { "ask-to-enable-ts-plugin": false } },
            "main.ts",
            async (session) => {
                await session.untilProps(false);
                expect(session.toasts).toEqual([]);
                expectCleanOutput(session);
            },
        ),
    );

    it(
        "Enable on Svelte's question turns the plugin on without a restart, the setting turns it off and on",
        TIMEOUT,
        () =>
            // `.svelte` first: Svelte asks once its file is open, before any `.ts` project is loaded.
            withSvelteAndTypescript(installed, BUNDLED, "App.svelte", async (session) => {
                await session.untilStarted();
                await session.answer("Enable");
                await until("the setting", () =>
                    session.harness.extensionConfiguration.getValue("svelte.enable-ts-plugin") === true ? true : null,
                );
                await session.open("main.ts");
                await session.untilProps(true);

                await session.harness.extensionConfiguration.updateValue("svelte.enable-ts-plugin", false);
                await session.untilProps(false);
                await session.harness.extensionConfiguration.updateValue("svelte.enable-ts-plugin", true);
                await session.untilProps(true);
                expect(session.starts()).toBe(1);
                expectCleanOutput(session);
            }),
    );

    it("a workspace TypeScript loads the plugin too: it is enabled for workspace versions", TIMEOUT, () =>
        withSvelteAndTypescript(
            installed,
            { ...ENABLED, diode: { lsp: { typescript: WORKSPACE_TYPESCRIPT } } },
            "main.ts",
            (session) => session.untilProps(true),
        ),
    );
});
