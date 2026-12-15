import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { provideCompletions } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import {
    buildJsonLanguageFeatures,
    type IJsonDocument,
    markerMessagesOnce,
    openJsonDocument,
    until,
} from "../../../../../TestUtils/JsonLanguageFeaturesHarness.ts";
import { MARKETPLACE_OFFLINE } from "../../../../../TestUtils/marketplaceEnv.ts";
import { fetchStockVsix } from "../../../../../TestUtils/stockVsix.ts";
import { installVsix } from "../../../../platform/extensionManagement/node/extensionInstaller.ts";
import type { IExtensionManifest } from "../../../../platform/extensions/common/iExtensionManifest.ts";

import type { IExtensionRegistration } from "./iExtensionEntry.ts";

// `contributes.jsonValidation` of stock extensions from the store: the built-in JSON client reads the manifest of an
// installed extension, the server loads its `./` schema from the install folder or an `https:` one from schemastore.
// The extensions are never activated: their schemas don't need their code.

const MARKDOWNLINT_ID = "DavidAnson.vscode-markdownlint";
const PRETTIER_ID = "esbenp.prettier-vscode";
const BASEDPYRIGHT_ID = "detachhead.basedpyright";

describe.skipIf(MARKETPLACE_OFFLINE)("ExtensionHost — jsonValidation of stock extensions", () => {
    const extensionsDir = fs.mkdtempSync(path.join(os.tmpdir(), "diode-vsix-"));
    const installed = new Map<string, IExtensionRegistration>();
    let json: IJsonDocument | undefined;

    beforeAll(buildJsonLanguageFeatures, 120_000);

    beforeAll(async () => {
        for (const stockId of [MARKDOWNLINT_ID, PRETTIER_ID, BASEDPYRIGHT_ID]) {
            const { id, version } = await installVsix((await fetchStockVsix(stockId)).vsixPath, extensionsDir);
            const installRoot = path.join(extensionsDir, `${id}-${version}`);
            const manifest = JSON.parse(
                fs.readFileSync(path.join(installRoot, "package.json"), "utf8"),
            ) as IExtensionManifest;
            installed.set(stockId, {
                id,
                manifest,
                mainPath: path.resolve(installRoot, manifest.main ?? "extension.js"),
                extensionPath: installRoot,
                activationEvents: [],
            });
        }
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

    async function completesOnce(doc: IJsonDocument, line: number, character: number, label: string): Promise<void> {
        await until(`completion of ${label}`, async () => {
            const { items } = await provideCompletions(doc.harness, doc.at(line, character));
            return items.some((item) => item.label === label);
        });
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
