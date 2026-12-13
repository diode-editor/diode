import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../base/common/uri.ts";
import type { EditorElement } from "../../editor/browser/editorElement.ts";
import type { ICoreCompletionItem } from "../../editor/common/languages/iCompletionSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../editor/common/services/languageFeatures.ts";
import { EditorOptionsServiceAdapter } from "../api/browser/editorOptionsServiceAdapter.ts";
import { WorkspaceEditServiceDIToken } from "../contrib/bulkEdit/browser/workspaceEditService.ts";
import { EditorGroupsServiceDIToken } from "../services/editor/common/editorGroupsService.ts";
import { EditorServiceDIToken } from "../services/editor/common/editorService.ts";

/**
 * vscodevim: `i`, type a word (the suggest popup opens), Escape. Vim's Escape is its own keybinding, it does not hide the
 * popup — it moves the caret one left through `editor.selections`. Upstream `SuggestModel._onCursorChange` cancels on
 * any selection change whose source is not `keyboard`/`deleteLeft`, so the popup closes. If it stays, Enter in Normal
 * mode (`acceptSelectedSuggestion`) writes the suggestion into the file.
 */
describe("Workbench: a selection set by an extension closes the suggest popup", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    const ITEMS: ICoreCompletionItem[] = [
        {
            label: "console",
            insertText: "console",
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 4 } },
        },
    ];

    function editor(): EditorElement {
        return h.testApp.querySelector("EditorElement") as EditorElement;
    }

    /** Waits for the auto-suggest debounce (120 ms) and the provider's response. */
    function settle(): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, 300));
    }

    beforeEach(() => {
        ws = createTempWorkspace({ prefix: "diode-suggest-ext-sel-", files: { "a.ts": "\n" } });
        h = createAppTestHarness({ workspaceFolder: ws.dir, openFile: ws.path("a.ts") });
        h.container.get(LanguageFeaturesServiceDIToken).completionProvider.register("*", {
            triggerCharacters: [],
            provideCompletionItems: () => Promise.resolve({ items: ITEMS, isIncomplete: false }),
        });
        h.workbench.focusEditor();
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    it("control: with the popup open and nothing moved, Enter accepts the item", async () => {
        for (const char of "cons") h.testApp.sendKey(char);
        await settle();
        h.testApp.sendKey("Enter");
        expect(editor().viewState.document.getText()).toBe("console\n");
    });

    it("the caret moved by the extension hides the popup, and Enter no longer accepts the item", async () => {
        for (const char of "cons") h.testApp.sendKey(char);
        await settle();

        // What `editor.selections = [...]` from the extension host lands on: vim's Escape puts the caret on `s`.
        const extensionEditors = new EditorOptionsServiceAdapter(
            h.container.get(EditorServiceDIToken),
            h.container.get(EditorGroupsServiceDIToken),
            h.container.get(WorkspaceEditServiceDIToken),
        );
        extensionEditors.setActiveEditorSelections(Uri.file(ws.path("a.ts")).toString(), [
            { anchorLine: 0, anchorCharacter: 3, activeLine: 0, activeCharacter: 3 },
        ]);
        await settle();

        h.testApp.sendKey("Enter");
        expect(editor().viewState.document.getText()).toBe("con\ns\n");
    });
});
