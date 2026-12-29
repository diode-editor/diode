import { TUIPasteEvent } from "@tuidom/core/dom/events/tuiPasteEvent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    createExtensionTestHarness,
    documentVersion,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { waitUntil } from "../../../../../TestUtils/timing.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { createSelection } from "../../../../editor/common/core/iSelection.ts";
import { inMemoryClipboardMetadata } from "../../../../platform/clipboard/common/clipboardMetadata.ts";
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

    it("[api:DocumentPasteTriggerKind.PasteAs] [api:DocumentPasteEditContext.only] [api:DocumentPasteProviderMetadata.providedPasteEditKinds] Paste As tells the extension what it is asked for", async () => {
        const notify = vi.fn();
        const ui = { pick: () => Promise.resolve(undefined), notify };
        const paste = { text: "abc", pasteOnNewLine: false };
        await service.pasteAs(paste, ui, { kinds: ["other"], only: "other" });
        expect(notify).toHaveBeenCalledWith("No paste edits for 'other' found");
        expect(editor.getText()).toBe("<old>\nrest");
        // The provider that names no such kind has not been asked.
        await service.pasteAs(paste, ui, { kinds: ["upper"], only: "upper" });
        expect(editor.getText()).toBe("<ABC>\nrest");
        await expect(harness.commandRegistry.execute("test.paste.calls")).resolves.toEqual([
            { text: "abc", replaced: ["old"], trigger: 1, only: "upper" },
        ]);
    });

    it("[api:DocumentPasteEditProvider.resolveDocumentPasteEdit] [api:DocumentPasteEdit.additionalEdit] the resolved snippet and additional edit are one undo step", async () => {
        await paste("resolve", "<late(arg)>\nimport\nrest");
        editor.undo();
        expect(editor.getText()).toBe("<old>\nrest");
    });

    it("[api:DocumentPasteEditProvider.prepareDocumentPaste] [api:DocumentPasteProviderMetadata.copyMimeTypes] [api:DataTransfer.set] [api:DataTransferItem.value] a cut reads the text before it is gone, and the paste gets the same object", async () => {
        const metadata = { id: "cut", isFromEmptySelection: false };
        inMemoryClipboardMetadata.set("old", metadata);
        editor.notifyCopy({ id: metadata.id, sourceRanges: [createRange(0, 1, 0, 4)] });
        editor.pushUndo(editor.viewState.cutSelections(false));
        expect(editor.getText()).toBe("<>\nrest");
        await paste("old", "<from old: old>\nrest");
        await paste("foreign", "<from old: oldFOREIGN>\nrest");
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
            triggerKind: 0,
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
