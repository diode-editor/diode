import { TUIPasteEvent } from "@tuidom/core/dom/events/tuiPasteEvent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { settle } from "../../../TestUtils/timing.ts";
import { Uri } from "../../base/common/uri.ts";
import type { EditorElement } from "../../editor/browser/editorElement.ts";
import type { DocumentPasteEdit } from "../../editor/common/languages/iDocumentPasteEditSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../editor/common/services/languageFeatures.ts";
import { ClipboardDIToken } from "../../platform/clipboard/common/iClipboard.ts";
import { IConfigurationServiceDIToken } from "../../platform/configuration/common/iConfigurationServiceDIToken.ts";

/** Both ways a paste comes in — Ctrl+V and the terminal's own — through the paste providers. */
describe("Workbench: paste edit providers", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    const provide = vi.fn((text: string): Partial<DocumentPasteEdit> => ({ insertText: text.toUpperCase() }));

    const editor = () => h.testApp.querySelector("EditorElement") as EditorElement;
    const frame = () => {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    };

    async function bracketedPaste(text: string): Promise<void> {
        editor().dispatchEvent(new TUIPasteEvent(text));
        await settle();
    }

    async function ctrlV(text: string): Promise<void> {
        await h.container.get(ClipboardDIToken).writeText(text);
        h.testApp.sendKey("Ctrl+V");
        await settle();
    }

    beforeEach(() => {
        provide.mockClear();
        ws = createTempWorkspace({ prefix: "diode-paste-edits-", files: { "a.txt": "<>\n" } });
        h = createAppTestHarness({ workspaceFolder: ws.dir, openFile: ws.path("a.txt") });
        h.container.get(LanguageFeaturesServiceDIToken).documentPasteEditProvider.register("*", {
            copyMimeTypes: [],
            pasteMimeTypes: ["text/plain"],
            provideDocumentPasteEdits: ({ dataTransfer }) =>
                Promise.resolve({
                    edits: [{ title: "Upper", kind: "upper", insertText: "", ...provide(dataTransfer[0][1]) }],
                    dispose: () => undefined,
                }),
        });
        h.workbench.focusEditor();
        h.testApp.sendKey("ArrowRight");
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    it.each([
        ["bracketed paste", bracketedPaste],
        ["Ctrl+V", ctrlV],
    ])("%s: the provider's text is in the frame, the caret after it, one undo takes it back", async (_name, paste) => {
        await paste("abc");
        expect(frame()).toContain("<ABC>");
        expect(editor().viewState.selections).toMatchObject([{ active: { line: 0, character: 4 } }]);
        h.testApp.sendKey("Ctrl+Z");
        expect(frame()).toContain("<>");
    });

    it("the text and the additional edit are one undo step", async () => {
        const resource = Uri.file(ws.path("a.txt")).toString();
        const range = { start: { line: 1, character: 0 }, end: { line: 1, character: 0 } };
        provide.mockReturnValueOnce({
            insertText: { snippet: "${1:in}" },
            additionalEdit: [{ resource, edits: [{ range, text: "import" }] }],
        });
        await bracketedPaste("abc");
        expect(editor().viewState.document.getText()).toBe("<in>\nimport");
        h.testApp.sendKey("Ctrl+Z");
        expect(editor().viewState.document.getText()).toBe("<>\n");
    });

    it("what a provider put on copy comes back with the paste of that text, over Ctrl+V and the terminal", async () => {
        const mimeType = "application/x-demo";
        h.container.get(LanguageFeaturesServiceDIToken).documentPasteEditProvider.register("*", {
            copyMimeTypes: [mimeType],
            pasteMimeTypes: [mimeType],
            prepareDocumentPaste: ({ ranges }) => Promise.resolve([[mimeType, `from ${String(ranges.length)}`]]),
            provideDocumentPasteEdits: ({ dataTransfer }) =>
                Promise.resolve({
                    edits: [{ title: "From", kind: "from", insertText: `[${dataTransfer.at(-1)?.[1] ?? ""}]` }],
                    dispose: () => undefined,
                }),
        });
        h.testApp.sendKey("Shift+ArrowRight");
        h.testApp.sendKey("Ctrl+X");
        await settle();
        expect(editor().viewState.document.getText()).toBe("<\n");
        h.testApp.sendKey("Ctrl+V");
        await settle();
        expect(frame()).toContain("<[from 1]");
        await bracketedPaste(">");
        expect(frame()).toContain("<[from 1][from 1]");
        await bracketedPaste("abc");
        expect(frame()).toContain("<[from 1][from 1]ABC");
    });

    it("editor.pasteAs.enabled off: the text as it is, at once", async () => {
        await h.container.get(IConfigurationServiceDIToken).updateValue("editor.pasteAs.enabled", false);
        editor().dispatchEvent(new TUIPasteEvent("abc"));
        expect(frame()).toContain("<abc>");
        expect(provide).not.toHaveBeenCalled();
    });
});
