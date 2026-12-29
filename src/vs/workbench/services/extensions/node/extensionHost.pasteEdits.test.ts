import { TUIPasteEvent } from "@tuidom/core/dom/events/tuiPasteEvent";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    documentVersion,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { waitUntil } from "../../../../../TestUtils/timing.ts";
import { createSelection } from "../../../../editor/common/core/iSelection.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import { CopyPasteService } from "../../../contrib/dropOrPasteInto/browser/copyPasteService.ts";

describe("ExtensionHost — DocumentPasteEditProvider (subprocess)", () => {
    let harness: IExtensionHarness;
    let service: CopyPasteService;
    let editor: TextEditorPane;

    beforeEach(async () => {
        harness = await createExtensionTestHarness({
            initialFile: { name: "main.txt", content: "<old>\nrest" },
            extensions: [extensionFixture("test.pasteEdits", "pasteEdits.cjs")],
        });
        service = new CopyPasteService(
            harness.group,
            harness.languageFeatures,
            createTestConfigurationService({ "editor.pasteAs.enabled": true }),
            harness.workspaceEditService,
        );
        editor = harness.group.getActiveEditor()!;
        await waitUntil("the paste provider", () => harness.languageFeatures.documentPasteEditProvider.has(editor));
        editor.viewState.selections = [createSelection(0, 1, 0, 4)];
    });

    afterEach(async () => {
        service.dispose();
        await harness.dispose();
    });

    async function paste(text: string, expected: string): Promise<void> {
        harness.app.querySelector("EditorElement")!.dispatchEvent(new TUIPasteEvent(text));
        await waitUntil(`the paste of ${text}, not ${editor.getText()}`, () => editor.getText() === expected);
        harness.app.render();
        expect(harness.app.backend.screenToString()).toContain(expected.split("\n")[0]);
    }

    it("[api:languages.registerDocumentPasteEditProvider] [api:DocumentPasteEditProvider.provideDocumentPasteEdits] the pasted text goes in as the extension made it", async () => {
        await paste("abc", "<ABC>\nrest");
        await expect(harness.commandRegistry.execute("test.paste.calls")).resolves.toEqual([
            { text: "abc", replaced: ["old"], trigger: 0 },
        ]);
    });

    it("[api:DocumentPasteEditProvider.resolveDocumentPasteEdit] [api:DocumentPasteEdit.additionalEdit] the resolved snippet and additional edit are one undo step", async () => {
        await paste("resolve", "<late(arg)>\nimport\nrest");
        editor.undo();
        expect(editor.getText()).toBe("<old>\nrest");
    });

    it("an answer can be resolved until it is released", async () => {
        const [{ handle }] = harness.host.getLanguageProviders();
        const uri = editor.uri.toString();
        const list = await harness.host.provideDocumentPasteEdits(handle, {
            uri,
            languageId: "plaintext",
            versionId: documentVersion(harness, uri),
            ranges: [],
            dataTransfer: [["text/plain", "abc"]],
        });
        const cacheId = [list?.cacheId ?? -1, 0] as const;
        await expect(harness.host.resolveDocumentPasteEdit(handle, cacheId)).resolves.toEqual({ insertText: "ABC" });
        harness.host.releaseDocumentPasteEdits(handle, cacheId[0]);
        await expect(harness.host.resolveDocumentPasteEdit(handle, cacheId)).resolves.toBeNull();
    });

    it("a provider that throws costs neither the paste nor the extension host", async () => {
        await paste("throw", "<throw>\nrest");
        await paste("abc", "<throwABC>\nrest");
    });
});
