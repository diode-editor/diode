import * as fs from "node:fs";
import * as path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { until } from "../../../../../TestUtils/basedpyrightFixture.ts";
import {
    ensureEslintLibrary,
    ESLINT_FLAT_CONFIG,
    ESLINT_ID,
    type IInstalledEslint,
    installEslint,
    JS_LANGUAGE_SERVICE,
    linkEslintLibrary,
    LINT_JS,
} from "../../../../../TestUtils/eslintFixture.ts";
import { createExtensionTestHarness } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { MARKETPLACE_OFFLINE } from "../../../../../TestUtils/marketplaceEnv.ts";
import { createTempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { WireMarker } from "../../../api/common/wireTypes.ts";

let installed: IInstalledEslint;
let eslintNodeModules: string;

// The server asks for the settings of each document (`workspace/configuration` with its uri), the client answers with
// `getConfiguration("eslint", uri)`.
describe.skipIf(MARKETPLACE_OFFLINE)("ExtensionHost — stock vscode-eslint.vsix in a workspace of two folders", () => {
    beforeAll(async () => {
        installed = await installEslint();
        eslintNodeModules = ensureEslintLibrary();
    }, 300_000);

    afterAll(() => {
        installed.dispose();
    });

    it(
        "[api:workspace.getConfiguration] eslint.options of one folder does not reach the other",
        { timeout: 240_000 },
        async () => {
            const repo = createTempWorkspace({ prefix: "diode-eslint-folders-" });
            const folder = (name: string) => {
                fs.mkdirSync(repo.path(name));
                linkEslintLibrary(repo.path(name), eslintNodeModules);
                repo.writeFile(`${name}/eslint.config.mjs`, ESLINT_FLAT_CONFIG);
                return { path: repo.path(name), name, lint: repo.writeFile(`${name}/lint.js`, LINT_JS) };
            };
            const strict = folder("strict");
            const lax = folder("lax");
            const published = new Map<string, readonly WireMarker[]>();
            const harness = await createExtensionTestHarness({
                languageService: JS_LANGUAGE_SERVICE,
                activateEvents: [],
                diagnosticsSink: (_owner, resource, markers) => published.set(resource, markers),
                extensions: [installed.registration],
                folderConfiguration: [
                    { uri: Uri.file(strict.path), settings: {} },
                    {
                        uri: Uri.file(lax.path),
                        settings: { "eslint.options": { overrideConfig: { rules: { "no-extra-semi": "off" } } } },
                    },
                ],
            });
            try {
                await harness.setWorkspaceFile(path.join(repo.dir, "w.code-workspace"), [strict, lax]);
                harness.group.openFile(strict.lint);
                harness.group.openFile(lax.lint);
                await harness.host.activateByEvent("onStartupFinished");
                expect(harness.host.hasExtension(ESLINT_ID)).toBe(true);

                const rules = (file: string): Promise<unknown[]> =>
                    until(`diagnostics in ${file}`, () => {
                        const markers = published.get(Uri.file(file).toString()) ?? [];
                        return Promise.resolve(markers.length > 0 ? markers.map((m) => m.code).toSorted() : null);
                    });
                expect(await rules(strict.lint)).toEqual(["no-extra-semi", "no-unused-vars"]);
                expect(await rules(lax.lint)).toEqual(["no-unused-vars"]);
            } finally {
                await harness.dispose();
                repo.dispose();
            }
        },
    );
});
