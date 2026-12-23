import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
    ensureEslintLibrary,
    ESLINT_FLAT_CONFIG,
    type IInstalledEslint,
    installEslint,
    JS_LANGUAGE_SERVICE,
    linkEslintLibrary,
    LINT_JS,
} from "../../../../../TestUtils/eslintFixture.ts";
import { type IFoldersWindow, openFoldersWindow } from "../../../../../TestUtils/foldersWindow.ts";
import { MARKETPLACE_OFFLINE } from "../../../../../TestUtils/marketplaceEnv.ts";

const SEMI_ONLY_CONFIG = 'export default [{ rules: { "no-extra-semi": "error" } }];\n';
const NO_SEMI_RULE = { "eslint.options": { overrideConfig: { rules: { "no-extra-semi": "off" } } } };
const FILES = {
    "strict/eslint.config.mjs": ESLINT_FLAT_CONFIG,
    "strict/lint.js": LINT_JS,
    "semi/eslint.config.mjs": SEMI_ONLY_CONFIG,
    "semi/lint.js": LINT_JS,
    // The config of `strict`, with a rule turned off by the settings of the folder.
    "lax/eslint.config.mjs": ESLINT_FLAT_CONFIG,
    "lax/lint.js": LINT_JS,
    "lax/.diode/settings.json": JSON.stringify(NO_SEMI_RULE),
};
const POLL = { timeout: 60_000 };

describe.skipIf(MARKETPLACE_OFFLINE)("ExtensionHost — stock vscode-eslint.vsix over several workspace folders", () => {
    let installed: IInstalledEslint;
    let eslintNodeModules: string;
    let window: IFoldersWindow;

    beforeAll(async () => {
        installed = await installEslint();
        eslintNodeModules = ensureEslintLibrary();
    }, 300_000);

    afterEach(async () => {
        await window.dispose();
    });

    afterAll(() => {
        installed.dispose();
    });

    const start = async (folders: readonly string[]): Promise<void> => {
        window = await openFoldersWindow({
            files: FILES,
            folders,
            extension: installed.registration,
            languageService: JS_LANGUAGE_SERVICE,
            activationEvent: "onStartupFinished",
        });
        for (const folder of ["strict", "semi", "lax"]) linkEslintLibrary(window.path(folder), eslintNodeModules);
    };
    const rules = (folder: string): unknown[] =>
        window
            .markers(`${folder}/lint.js`)
            .map((marker) => marker.code)
            .toSorted();

    it(
        "[api:workspace.getConfiguration] each folder has the rules of its own config and of its own eslint.options",
        { timeout: 240_000 },
        async () => {
            await start(["strict", "semi", "lax"]);
            for (const folder of ["strict", "semi", "lax"]) window.open(`${folder}/lint.js`);
            await expect.poll(() => rules("strict"), POLL).toEqual(["no-extra-semi", "no-unused-vars"]);
            await expect.poll(() => rules("semi"), POLL).toEqual(["no-extra-semi"]);
            await expect.poll(() => rules("lax"), POLL).toEqual(["no-unused-vars"]);
        },
    );

    it("a folder added on the fly is linted with its own config and settings", { timeout: 240_000 }, async () => {
        await start(["strict"]);
        window.open("strict/lint.js");
        await expect.poll(() => rules("strict"), POLL).toEqual(["no-extra-semi", "no-unused-vars"]);

        await window.setFolders(["strict", "lax"]);
        window.open("lax/lint.js");
        await expect.poll(() => rules("lax"), POLL).toEqual(["no-unused-vars"]);
        expect(rules("strict")).toEqual(["no-extra-semi", "no-unused-vars"]);
    });
});
