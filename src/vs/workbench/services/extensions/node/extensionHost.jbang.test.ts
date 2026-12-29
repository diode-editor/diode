import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { TUIPasteEvent } from "@tuidom/core/dom/events/tuiPasteEvent";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createExtensionTestHarness } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { registrationFromInstalled } from "../../../../../TestUtils/installedExtensionRegistration.ts";
import { MARKETPLACE_OFFLINE } from "../../../../../TestUtils/marketplaceEnv.ts";
import { fetchStockVsix } from "../../../../../TestUtils/stockVsix.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { waitUntil } from "../../../../../TestUtils/timing.ts";
import { createCursorSelection } from "../../../../editor/common/core/iSelection.ts";
import { NULL_LANGUAGE_SERVICE } from "../../../../editor/common/languages/iLanguageService.ts";
import { installVsix } from "../../../../platform/extensionManagement/node/extensionInstaller.ts";
import { CopyPasteService } from "../../../contrib/dropOrPasteInto/browser/copyPasteService.ts";

import type { IExtensionRegistration } from "./iExtensionEntry.ts";

const SCRIPT = '///usr/bin/env jbang "$0" "$@" ; exit $?\n\nclass demo {}\n';
const MAVEN = `<dependency>
    <groupId>info.picocli</groupId>
    <artifactId>picocli</artifactId>
    <version>4.7.6</version>
</dependency>`;

describe.skipIf(MARKETPLACE_OFFLINE)("ExtensionHost — stock JBang from the marketplace", () => {
    let extensionsDir: string;
    let registration: IExtensionRegistration;

    beforeAll(async () => {
        extensionsDir = fs.mkdtempSync(path.join(os.tmpdir(), "diode-vsix-"));
        const { id, version } = await installVsix(
            (await fetchStockVsix("jbangdev.jbang-vscode")).vsixPath,
            extensionsDir,
        );
        const installed = await registrationFromInstalled(extensionsDir, id, version);
        // Without redhat.java, which takes a JDK: only its project synchronisation needs it.
        registration = { ...installed, manifest: { ...installed.manifest, extensionDependencies: [] } };
    }, 180_000);

    afterAll(() => {
        fs.rmSync(extensionsDir, { recursive: true, force: true });
    });

    it(
        "[api:languages.registerDocumentPasteEditProvider] a Maven <dependency> pasted into a script becomes //DEPS",
        { timeout: 60_000 },
        async () => {
            const harness = await createExtensionTestHarness({
                languageService: { ...NULL_LANGUAGE_SERVICE, getLanguageIdForResource: () => "java" },
                activateEvents: [],
                extensions: [registration],
            });
            const service = new CopyPasteService(
                harness.group,
                harness.languageFeatures,
                createTestConfigurationService({ "editor.pasteAs.enabled": true }),
                harness.workspaceEditService,
            );
            try {
                harness.group.openFile(harness.writeFile("demo.java", SCRIPT));
                await harness.host.activateByEvent("onLanguage:java");
                const editor = harness.group.getActiveEditor()!;
                await waitUntil("the paste provider", () =>
                    harness.languageFeatures.documentPasteEditProvider.has(editor),
                );
                editor.viewState.selections = [createCursorSelection(1, 0)];
                harness.app.querySelector("EditorElement")!.dispatchEvent(new TUIPasteEvent(MAVEN));
                await waitUntil("the converted paste", () => editor.getText() !== SCRIPT);
                expect(editor.getText().split("\n")[1]).toBe("//DEPS info.picocli:picocli:4.7.6");
            } finally {
                service.dispose();
                await harness.dispose();
            }
        },
    );
});
