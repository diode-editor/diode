import { createRequire } from "node:module";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import { manifestWithDefaults } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import {
    createExtensionTestHarness,
    documentVersion,
    type IExtensionHarness,
    provideCompletions,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { ICoreCompletionItem } from "../../../../editor/common/languages/iCompletionSource.ts";
import { CompletionTriggerKind } from "../../../../editor/common/languages/iCompletionSource.ts";
import type { ILanguageService } from "../../../../editor/common/languages/iLanguageService.ts";
import { NULL_LANGUAGE_SERVICE } from "../../../../editor/common/languages/iLanguageService.ts";

import type { IExtensionRegistration } from "./iExtensionEntry.ts";

// Regression: the stock converter does `new code.CompletionList(...)` on every response, but the `vscode` stub did not
// export the class: the error went only to `client.outputChannel` and the popup was silently empty. A unit test on
// the stub does not catch this.

const require_ = createRequire(import.meta.url);
const REPO_ROOT = fileURLToPath(new URL("../../../../../..", import.meta.url));
const CLIENT_BUNDLE = path.join(REPO_ROOT, "extensions/diode-lsp-typescript/out/extension.cjs");
const SERVER_CLI = require_.resolve("typescript-language-server/lib/cli.mjs");
const TSSERVER_JS = require_.resolve("typescript/lib/tsserver.js");

const TS_LANGUAGE_SERVICE: ILanguageService = {
    ...NULL_LANGUAGE_SERVICE,
    getLanguageIdForResource: (filePath) => (filePath.endsWith(".ts") ? "typescript" : undefined),
    getLanguageDisplayName: () => undefined,
};

const DEFS_TS = 'export function greet(name: string): string {\n    return "hi " + name;\n}\n';
const MAIN_TS = "const d = new Date();\nd.\n";

function lspClientRegistration(): IExtensionRegistration {
    return {
        id: "diode.diode-lsp-typescript",
        manifest: manifestWithDefaults(
            { name: "diode-lsp-typescript", publisher: "diode", version: "0.1.0" },
            {
                "diode.lsp.typescript.enabled": true,
                "diode.lsp.typescript.serverPath": "",
                "diode.lsp.typescript.tsserverPath": "",
            },
        ),
        mainPath: CLIENT_BUNDLE,
        activationEvents: ["onLanguage:typescript"],
    };
}

async function until<T>(what: string, probe: () => Promise<T | null>, timeoutMs = 60_000): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const result = await probe();
        if (result !== null) return result;
        if (Date.now() > deadline) throw new Error(`until(${what}) timed out after ${String(timeoutMs)}ms`);
        await settle(500);
    }
}

describe("ExtensionHost — completion from the stock typescript-language-server", () => {
    beforeAll(async () => {
        const { buildExtensions } = (await import(
            new URL("../../../../../../scripts/build-extensions.mjs", import.meta.url).href
        )) as { buildExtensions: (options: { repoRoot: string }) => Promise<unknown> };
        await buildExtensions({ repoRoot: REPO_ROOT });
    }, 120_000);

    it("type members after a dot reach the core", { timeout: 180_000 }, async () => {
        const outputLines: { level: string; value: string }[] = [];
        const harness: IExtensionHarness = await createExtensionTestHarness({
            languageService: TS_LANGUAGE_SERVICE,
            activateEvents: [],
            configuration: {
                diode: { lsp: { typescript: { serverPath: SERVER_CLI, tsserverPath: TSSERVER_JS } } },
            },
            outputSink: {
                append: (_channel, _label, level, value) => outputLines.push({ level, value }),
                show: () => undefined,
                clear: () => undefined,
                hide: () => undefined,
            },
            extensions: [lspClientRegistration()],
        });
        try {
            harness.writeFile("tsconfig.json", JSON.stringify({ compilerOptions: { strict: true } }));
            harness.writeFile("defs.ts", DEFS_TS);
            const mainPath = harness.writeFile("main.ts", MAIN_TS);
            const mainUri = Uri.file(mainPath).toString();

            harness.group.openFile(mainPath);
            await harness.host.activateByEvent("onLanguage:typescript");

            const completionAt = async (line: number, character: number): Promise<readonly ICoreCompletionItem[]> => {
                const result = await provideCompletions(harness, {
                    uri: mainUri,
                    languageId: "typescript",
                    versionId: documentVersion(harness, mainUri),
                    line,
                    character,
                    triggerKind: CompletionTriggerKind.TriggerCharacter,
                    triggerCharacter: ".",
                });
                return result.items;
            };

            const items = await until("completion after `d.`", async () => {
                const found = await completionAt(1, 2);
                return found.length > 0 ? found : null;
            });

            const labels = items.map((item) => item.label);
            expect(labels).toContain("getTime");
            expect(labels).toContain("toISOString");

            const conversionErrors = outputLines.filter((line) =>
                /is not a constructor|Converting|Cannot read propert/i.test(line.value),
            );
            expect(conversionErrors).toEqual([]);

            // tsserver returns dot-accessor items: the range covers the dot itself, insertText/filterText start with
            // it (`.getTime`), so the prefix comes from the provider's range and filtering uses `filterText`, not label.
            const getTime = items.find((item) => item.label === "getTime");
            expect(getTime?.range).toMatchObject({
                start: { line: 1, character: 1 },
                end: { line: 1, character: 2 },
            });
            expect(getTime?.insertText).toBe(".getTime");
            expect(getTime?.filterText).toBe(".getTime");

            // The description arrives only on resolve: the stock client's `resolveSupport` contract.
            expect(getTime?.detail).toBeUndefined();
            expect(getTime?.id).toBeDefined();
            const resolved = await harness.host.resolveCompletionItem(getTime!.id!);
            expect(resolved?.detail).toContain("getTime");
        } finally {
            await harness.dispose();
        }
    });

    it("auto-import arrives as additional edits on resolve", { timeout: 180_000 }, async () => {
        const harness: IExtensionHarness = await createExtensionTestHarness({
            languageService: TS_LANGUAGE_SERVICE,
            activateEvents: [],
            configuration: {
                diode: { lsp: { typescript: { serverPath: SERVER_CLI, tsserverPath: TSSERVER_JS } } },
            },
            extensions: [lspClientRegistration()],
        });
        try {
            harness.writeFile("tsconfig.json", JSON.stringify({ compilerOptions: { strict: true } }));
            harness.writeFile("defs.ts", DEFS_TS);
            const mainPath = harness.writeFile("main.ts", "gree\n");
            const mainUri = Uri.file(mainPath).toString();
            harness.group.openFile(mainPath);
            await harness.host.activateByEvent("onLanguage:typescript");

            const greet = await until("greet item from a sibling module", async () => {
                const result = await provideCompletions(harness, {
                    uri: mainUri,
                    languageId: "typescript",
                    versionId: documentVersion(harness, mainUri),
                    line: 0,
                    character: 4,
                });
                return result.items.find((item) => item.label === "greet" && item.id !== undefined) ?? null;
            });

            const resolved = await until("resolve with an import edit", async () => {
                const found = await harness.host.resolveCompletionItem(greet.id!);
                return found?.additionalEdits !== undefined ? found : null;
            });
            const importEdit = resolved.additionalEdits?.[0];
            expect(importEdit?.text).toContain("import");
            expect(importEdit?.text).toContain("greet");
        } finally {
            await harness.dispose();
        }
    });
});
