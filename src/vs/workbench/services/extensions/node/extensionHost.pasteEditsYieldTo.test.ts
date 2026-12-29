import { TUIPasteEvent } from "@tuidom/core/dom/events/tuiPasteEvent";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { waitUntil } from "../../../../../TestUtils/timing.ts";
import { createSelection } from "../../../../editor/common/core/iSelection.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import { CopyPasteService } from "../../../contrib/dropOrPasteInto/browser/copyPasteService.ts";

/**
 * VS Code has a built-in plain text paste edit of the kind `text.plain`. An extension's edit that yields to it is only an
 * alternative (for the paste selector): a plain Ctrl+V keeps the text as it was copied.
 */
describe("ExtensionHost — DocumentPasteEdit.yieldTo and the built-in plain text edit (subprocess)", () => {
    let harness: IExtensionHarness;
    let service: CopyPasteService;
    let editor: TextEditorPane;

    beforeEach(async () => {
        harness = await createExtensionTestHarness({
            initialFile: { name: "main.txt", content: "<>" },
            extensions: [extensionFixture("test.pasteEditsYieldTo", "pasteEditsYieldTo.cjs")],
        });
        service = new CopyPasteService(
            harness.group,
            harness.languageFeatures,
            createTestConfigurationService({ "editor.pasteAs.enabled": true }),
            harness.workspaceEditService,
        );
        editor = harness.group.getActiveEditor()!;
        await waitUntil("the paste provider", () => harness.languageFeatures.documentPasteEditProvider.has(editor));
        editor.viewState.selections = [createSelection(0, 1, 0, 1)];
    });

    afterEach(async () => {
        service.dispose();
        await harness.dispose();
    });

    it.each([
        ["Text", "text", "<text>"],
        ["Text.append('plain')", "plain", "<plain>"],
        ["a kind nobody provides", "absent", "<special(absent)>"],
    ])("[api:DocumentPasteEdit.yieldTo] an edit that yields to %s", async (_kind, text, expected) => {
        harness.app.querySelector("EditorElement")!.dispatchEvent(new TUIPasteEvent(text));
        await waitUntil("the paste", () => editor.getText() !== "<>");
        harness.app.render();
        expect(harness.app.backend.screenToString()).toContain(expected);
    });
});
