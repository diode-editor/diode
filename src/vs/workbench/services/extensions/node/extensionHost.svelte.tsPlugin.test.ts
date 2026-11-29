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
    buildTypescriptLspExtension,
    BUNDLED_TYPESCRIPT,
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

    it("enabled: completion, hover, F12 and rename in a .ts file reach the component", TIMEOUT, () =>
        withSvelteAndTypescript(installed, ENABLED, "main.ts", async (session) => {
            const { harness } = session;
            await session.untilProps(true);
            const hovers = await provideHovers(harness, session.at("label:", 1));
            expect(hovers.flatMap((hover) => hover.contents).join("\n")).toContain("label: string");

            const found = await provideDefinitions(harness, session.at("new Button", 5));
            // Besides the component, tsserver also names the shim class it extends; VS Code lists both in a peek.
            expect(found.map(({ uri }) => uri)).toContain(session.uriOf("Button.svelte"));

            // Last: it edits the files. The plugin maps the prop to its attribute in the markup.
            const result = await provideRename(harness, session.at("label:", 1), "caption");
            expect(result).toEqual({ applied: true });
            expect(harness.group.getActiveEditor()?.getText()).toContain('props: { caption: "Save" }');
            const app = path.join(harness.tmpDir, "App.svelte");
            await until("App.svelte on the disk", () =>
                fs.readFileSync(app, "utf8").includes('<Button caption="Add" on:click={increment} />') ? true : null,
            );
            expectCleanOutput(session);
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
                session.open("main.ts");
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
