import * as fs from "node:fs";
import * as path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    documentVersion,
    provideCompletions,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { MARKETPLACE_OFFLINE } from "../../../../../TestUtils/marketplaceEnv.ts";
import { type IInstalledMaven, installMaven, MAVEN_ID } from "../../../../../TestUtils/mavenFixture.ts";
import { drawSelections } from "../../../../../TestUtils/snippetPane.ts";
import { waitUntil } from "../../../../../TestUtils/timing.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { CompletionItemInsertTextRule } from "../../../../editor/common/languages/iCompletionSource.ts";
import { type ILanguageService, NULL_LANGUAGE_SERVICE } from "../../../../editor/common/languages/iLanguageService.ts";
import { SnippetController2 } from "../../../../editor/contrib/snippet/browser/snippetController2.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import type { TextFileModel } from "../../textfile/common/textFileModel.ts";

// Stock vscjava.vscode-maven: the `dependency` item of `pom.xml` is a `SnippetString`. It must reach the core as a
// snippet (#1290), and inserted as accept does it, give tab stops and the snippet's lines indented from the caret's.
// Accept itself is gated hermetically (completionService.snippet.test.ts); this suite checks the real extension.

const POM = [
    '<?xml version="1.0"?>',
    '<project xmlns="http://maven.apache.org/POM/4.0.0">',
    "  <modelVersion>4.0.0</modelVersion>",
    "  <groupId>a</groupId>",
    "  <artifactId>b</artifactId>",
    "  <version>1.0</version>",
    "  <dependencies>",
    "    ",
    "  </dependencies>",
    "</project>",
    "",
].join("\n");

const XML_LANGUAGE_SERVICE: ILanguageService = {
    ...NULL_LANGUAGE_SERVICE,
    getLanguageIdForResource: (filePath) => (filePath.endsWith(".xml") ? "xml" : undefined),
    getLanguageDisplayName: () => undefined,
};

let installed: IInstalledMaven;

describe.skipIf(MARKETPLACE_OFFLINE)("ExtensionHost — stock vscjava.vscode-maven snippets in pom.xml", () => {
    beforeAll(async () => {
        installed = await installMaven();
        expect(installed.registration.id).toBe(MAVEN_ID);
    }, 120_000);

    afterAll(() => {
        installed.dispose();
    });

    it(
        "the dependency item arrives as a snippet and goes in with tab stops and indentation",
        { timeout: 120_000 },
        async () => {
            const harness = await createExtensionTestHarness({
                languageService: XML_LANGUAGE_SERVICE,
                activateEvents: [],
                extensions: [installed.registration],
            });
            try {
                const file = path.join(harness.tmpDir, "pom.xml");
                fs.writeFileSync(file, POM);
                harness.group.openFile(file);
                // Activation awaits `setContext` (the workbench contributes it) before it registers the pom providers.
                harness.commandRegistry.register("setContext", () => undefined);
                await harness.host.activateByEvent("workspaceContains:**/pom.xml");
                const editor = harness.group.getActiveEditor() as TextEditorPane<TextFileModel> | null;
                if (editor === null) throw new Error("no active editor");
                const fileUri = Uri.file(file);
                const target = { uri: fileUri, languageId: "xml" };
                await waitUntil(
                    "the pom completion provider",
                    () => harness.languageFeatures.completionProvider.has(target),
                    60_000,
                );
                const uri = fileUri.toString();
                const request = {
                    uri,
                    languageId: "xml",
                    versionId: documentVersion(harness, uri),
                    line: 7,
                    character: 4,
                };

                const { items } = await provideCompletions(harness, request);
                const dependency = items.find((item) => item.label === "dependency");
                expect(dependency).toBeDefined();
                expect((dependency?.insertTextRules ?? 0) & CompletionItemInsertTextRule.InsertAsSnippet).not.toBe(0);
                expect(dependency?.insertText).toContain("$1");

                // As accept inserts it: the item's template at the caret, whitespace adjusted.
                SnippetController2.get(editor).apply(
                    [{ range: createRange(7, 4, 7, 4), template: dependency?.insertText ?? "" }],
                    {},
                );
                expect(drawSelections(editor).split("\n").slice(7, 12)).toEqual([
                    "    <dependency>",
                    "      <groupId>|</groupId>",
                    "      <artifactId></artifactId>",
                    "    </dependency>",
                    "  </dependencies>",
                ]);
                expect(SnippetController2.get(editor).isInSnippet).toBe(true);
            } finally {
                await harness.dispose();
            }
        },
    );
});
