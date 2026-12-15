import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { BASEDPYRIGHT_ID } from "../../../../../TestUtils/basedpyrightFixture.ts";
import { registrationFromInstalled } from "../../../../../TestUtils/installedExtensionRegistration.ts";
import {
    buildJsonLanguageFeatures,
    completesOnce,
    type IJsonDocument,
    markerMessagesOnce,
    openJsonDocument,
} from "../../../../../TestUtils/JsonLanguageFeaturesHarness.ts";
import { MARKETPLACE_OFFLINE } from "../../../../../TestUtils/marketplaceEnv.ts";
import { PRETTIER_ID } from "../../../../../TestUtils/prettierFixture.ts";
import { fetchStockVsix } from "../../../../../TestUtils/stockVsix.ts";
import { installVsix } from "../../../../platform/extensionManagement/node/extensionInstaller.ts";

import type { IExtensionRegistration } from "./iExtensionEntry.ts";

// `contributes.jsonValidation` of stock extensions from the store: the built-in JSON client reads the manifest of an
// installed extension, the server loads its `./` schema from the install folder or an `https:` one from schemastore.
// The extensions are never activated: their schemas don't need their code.

const MARKDOWNLINT_ID = "DavidAnson.vscode-markdownlint";

describe.skipIf(MARKETPLACE_OFFLINE)("ExtensionHost — jsonValidation of stock extensions", () => {
    const extensionsDir = fs.mkdtempSync(path.join(os.tmpdir(), "diode-vsix-"));
    const installed = new Map<string, IExtensionRegistration>();
    let json: IJsonDocument | undefined;

    beforeAll(buildJsonLanguageFeatures, 120_000);

    beforeAll(async () => {
        await Promise.all(
            [MARKDOWNLINT_ID, PRETTIER_ID, BASEDPYRIGHT_ID].map(async (stockId) => {
                const { id, version } = await installVsix((await fetchStockVsix(stockId)).vsixPath, extensionsDir);
                const registration = await registrationFromInstalled(extensionsDir, id, version);
                installed.set(stockId, { ...registration, activationEvents: [] });
            }),
        );
    }, 300_000);

    afterAll(() => {
        fs.rmSync(extensionsDir, { recursive: true, force: true });
    });

    afterEach(async () => {
        await json?.harness.dispose();
        json = undefined;
    });

    async function open(stockId: string, fileName: string, content: string): Promise<IJsonDocument> {
        json = await openJsonDocument(fileName, content, {
            beforeActivation: (harness) => harness.host.registerExtension(installed.get(stockId)!),
        });
        return json;
    }

    it("markdownlint: `.markdownlint.json` completes rules and marks a wrong value", { timeout: 60_000 }, async () => {
        const keys = await open(MARKDOWNLINT_ID, "docs/.markdownlint.json", '{\n  ""\n}\n');
        await completesOnce(keys, 1, 3, "MD013");
        await keys.harness.dispose();

        const wrong = await open(MARKDOWNLINT_ID, ".markdownlint.json", '{ "MD013": 5 }\n');
        expect(await markerMessagesOnce(wrong, "Incorrect type")).toHaveLength(1);
        expect(wrong.markers()[0]?.range.start).toEqual({ line: 0, character: 11 });
    });

    it("prettier: `.prettierrc` takes its schema from schemastore", { timeout: 90_000 }, async () => {
        const keys = await open(PRETTIER_ID, "web/.prettierrc", '{\n  ""\n}\n');
        await completesOnce(keys, 1, 3, "semi");
        await keys.harness.dispose();

        const wrong = await open(PRETTIER_ID, ".prettierrc", '{ "semi": 1 }\n');
        expect(await markerMessagesOnce(wrong, "Incorrect type")).toEqual(['Incorrect type. Expected "boolean".']);
    });

    it("basedpyright: `pyrightconfig.json` completes its options", { timeout: 60_000 }, async () => {
        const doc = await open(BASEDPYRIGHT_ID, "pyrightconfig.json", '{\n  ""\n}\n');
        await completesOnce(doc, 1, 3, "typeCheckingMode");
    });
});
