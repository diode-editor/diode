import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEditorPane, type TextEditorPane } from "../../../../../TestUtils/TextEditorPaneFactory.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { setUnexpectedErrorHandler } from "../../../../base/common/errors.ts";
import { inMemoryClipboardMetadata } from "../../../../platform/clipboard/common/clipboardMetadata.ts";
import { createRange } from "../../../common/core/iRange.ts";
import { createCursorSelection, createSelection } from "../../../common/core/iSelection.ts";
import type {
    DocumentPasteEdit,
    DocumentPasteEditProvider,
    IDocumentPasteEditList,
    IDocumentPasteEditsRequest,
} from "../../../common/languages/iDocumentPasteEditSource.ts";
import type { BulkEdit } from "../../../common/languages/workspaceEdit.ts";
import { LanguageFeaturesService } from "../../../common/services/languageFeaturesService.ts";

import { CopyPasteController } from "./copyPasteController.ts";

const UPPER: DocumentPasteEdit = { title: "Upper", kind: "upper", insertText: "ABC" };

describe("CopyPasteController", () => {
    let pane: TextEditorPane;
    let features: LanguageFeaturesService;
    let controller: CopyPasteController;
    let enabled: boolean;
    const errors = vi.fn();
    const applyEdit = vi.fn<(edit: BulkEdit, label: string) => Promise<boolean>>();

    const text = () => pane.viewState.document.getText();
    const list = (...edits: DocumentPasteEdit[]) => ({ edits, dispose: vi.fn() });

    /** The provider answers when the test says so. */
    function deferredProvider() {
        const { promise, resolve: answer } = Promise.withResolvers<IDocumentPasteEditList | null>();
        const provide = vi.fn<DocumentPasteEditProvider["provideDocumentPasteEdits"]>(() => promise);
        register(provide);
        return { provide, answer };
    }

    function register(
        provideDocumentPasteEdits: DocumentPasteEditProvider["provideDocumentPasteEdits"],
        extra: Partial<DocumentPasteEditProvider> = {},
    ): void {
        features.documentPasteEditProvider.register("*", {
            pasteMimeTypes: ["text/plain"],
            provideDocumentPasteEdits,
            ...extra,
        });
    }

    beforeEach(() => {
        pane = createEditorPane();
        pane.viewState.document.applyEdits([{ range: createRange(0, 0, 0, 0), text: "one\ntwo" }]);
        pane.viewState.selections = [createCursorSelection(0, 3)];
        features = new LanguageFeaturesService();
        enabled = true;
        errors.mockReset();
        setUnexpectedErrorHandler(errors);
        applyEdit.mockReset().mockResolvedValue(true);
        controller = new CopyPasteController(pane, {
            providers: features.documentPasteEditProvider,
            isEnabled: () => enabled,
            applyEdit,
        });
    });

    afterEach(() => {
        controller.dispose();
        pane.dispose();
        inMemoryClipboardMetadata.set("", { isFromEmptySelection: false });
        setUnexpectedErrorHandler((error) => {
            console.error(error);
        });
    });

    describe("the fast path is synchronous and asks nobody", () => {
        it("without providers, keeping pasteOnNewLine", () => {
            pane.paste("X\n", true);
            expect(text()).toBe("X\none\ntwo");
            pane.paste("Y\n", false);
            expect(text()).toBe("X\noneY\n\ntwo");
        });

        it("with a provider of other types", () => {
            const provide = vi.fn();
            register(provide, { pasteMimeTypes: ["image/*"] });
            pane.paste("abc", false);
            expect(text()).toBe("oneabc\ntwo");
            expect(provide).not.toHaveBeenCalled();
        });

        it("with the setting off", () => {
            const { provide } = deferredProvider();
            enabled = false;
            pane.paste("abc", false);
            expect(text()).toBe("oneabc\ntwo");
            expect(provide).not.toHaveBeenCalled();
        });

        it("in a read-only editor, where the paste changes nothing", () => {
            const { provide } = deferredProvider();
            vi.spyOn(pane, "readOnly", "get").mockReturnValue(true);
            pane.paste("abc", false);
            expect(provide).not.toHaveBeenCalled();
        });
    });

    it("asks with the selections and the text, and applies the first edit under its title", async () => {
        pane.viewState.selections = [createSelection(0, 0, 0, 3), createCursorSelection(1, 0)];
        const answer = list(UPPER, { ...UPPER, title: "Second" });
        const provide = vi.fn((_request: IDocumentPasteEditsRequest) => Promise.resolve(answer));
        // One matching type is enough.
        register(provide, { pasteMimeTypes: ["image/*", "text/plain"] });

        pane.paste("abc", false);
        expect(text()).toBe("one\ntwo");
        await settle(0);

        const ranges = [createRange(0, 0, 0, 3), createRange(1, 0, 1, 0)];
        const { document } = pane.viewState;
        expect(provide.mock.calls[0][0]).toEqual({
            uri: pane.uri.toString(),
            languageId: pane.languageId,
            versionId: document.versionId,
            ranges,
            dataTransfer: [["text/plain", "abc"]],
        });
        const edits = ranges.map((range) => ({ range, text: "ABC$0", insertAsSnippet: true }));
        expect(applyEdit.mock.calls).toEqual([[[{ resource: pane.uri.toString(), edits }], "Upper"]]);
        expect(text()).toBe("one\ntwo");
        expect(answer.dispose).toHaveBeenCalledOnce();
    });

    it("text copied here comes with vscode-editor-data, which a provider may ask for", async () => {
        inMemoryClipboardMetadata.set("abc", { isFromEmptySelection: true });
        const provide = vi.fn((_request: IDocumentPasteEditsRequest) => Promise.resolve(null));
        register(provide, { pasteMimeTypes: ["vscode-editor-data"] });
        pane.paste("abc", false);
        await settle(0);
        const [plain, [mimeType, data]] = provide.mock.calls[0][0].dataTransfer;
        expect(plain).toEqual(["text/plain", "abc"]);
        expect(mimeType).toBe("vscode-editor-data");
        expect(JSON.parse(data)).toEqual({ version: 1, isFromEmptySelection: true, multicursorText: null, mode: null });

        pane.paste("foreign", false);
        expect(provide).toHaveBeenCalledOnce();
    });

    it("yieldTo decides between the providers; the chosen edit is resolved by its own provider", async () => {
        const resolve = vi.fn((edit: DocumentPasteEdit) => Promise.resolve({ ...edit, insertText: "late" }));
        const other = vi.fn();
        const chosen = { ...UPPER, kind: "chosen" };
        register(() => Promise.resolve(list({ ...UPPER, yieldTo: ["chosen"] })), { resolveDocumentPasteEdit: other });
        register(() => Promise.resolve(list({ ...UPPER, kind: "x", yieldTo: ["chosen"] })), {
            resolveDocumentPasteEdit: other,
        });
        register(() => Promise.resolve(list(chosen)), { resolveDocumentPasteEdit: resolve });
        pane.paste("abc", false);
        await settle(0);
        expect(resolve.mock.calls[0][0]).toBe(chosen);
        expect(other).not.toHaveBeenCalled();
        expect(applyEdit.mock.calls[0][0]).toMatchObject([{ edits: [{ text: "late$0" }] }]);
    });

    it("an edit that yields to the plain text leaves the paste to it; the next edits do not", async () => {
        const resolveDocumentPasteEdit = vi.fn();
        register(() => Promise.resolve(list({ ...UPPER, yieldTo: ["text"] })), { resolveDocumentPasteEdit });
        pane.paste("abc", false);
        await settle(0);
        expect(text()).toBe("oneabc\ntwo");
        expect(resolveDocumentPasteEdit).not.toHaveBeenCalled();

        register(() => Promise.resolve(list({ ...UPPER, title: "Eager" })));
        pane.paste("abc", false);
        await settle(0);
        expect(applyEdit.mock.calls[0][1]).toBe("Eager");
    });

    describe("the ordinary paste, in one undo step", () => {
        async function expectPlainPaste(): Promise<void> {
            pane.paste("X\n", true);
            await settle(0);
            expect(text()).toBe("X\none\ntwo");
            pane.undo();
            expect(text()).toBe("one\ntwo");
        }

        it("when nobody answers", async () => {
            register(() => Promise.resolve(null));
            await expectPlainPaste();
            expect(applyEdit).not.toHaveBeenCalled();
        });

        it("when the only provider fails; a failing one does not cost the others their edits", async () => {
            const error = new Error("boom");
            register(() => Promise.reject(error));
            await expectPlainPaste();
            expect(errors).toHaveBeenCalledWith(error);
            register(() => Promise.resolve(list(UPPER)));
            pane.paste("abc", false);
            await settle(0);
            expect(applyEdit).toHaveBeenCalledOnce();
        });

        it("when the resolve fails", async () => {
            const error = new Error("boom");
            register(() => Promise.resolve(list(UPPER)), { resolveDocumentPasteEdit: () => Promise.reject(error) });
            await expectPlainPaste();
            expect(errors).toHaveBeenCalledWith(error);
        });

        it("when the edit could not be applied", async () => {
            applyEdit.mockResolvedValue(false);
            register(() => Promise.resolve(list(UPPER)));
            await expectPlainPaste();
        });
    });

    it("an edit of nothing takes the paste over", async () => {
        register(() => Promise.resolve(list({ ...UPPER, insertText: "" })));
        pane.paste("abc", false);
        await settle(0);
        expect(text()).toBe("one\ntwo");
        expect(applyEdit).not.toHaveBeenCalled();

        pane.paste("next", false);
        expect(text()).toBe("one\ntwo");
    });

    describe("while the providers think", () => {
        it("typing gives up on them: the text goes in where it was pasted, before what was typed", async () => {
            const { provide, answer } = deferredProvider();
            const { document } = pane.viewState;
            const track = vi.spyOn(document, "deltaDecorations");
            const apply = vi.spyOn(pane, "applyExternalEdits");
            pane.paste("abc", false);
            const [id] = track.mock.results[0].value as string[];
            expect(document.getDecorationRange(id)).not.toBeNull();
            pane.pushUndo(pane.viewState.type("x"));
            await settle(0);
            expect(text()).toBe("oneabcx\ntwo");
            expect(pane.viewState.selections).toMatchObject([{ active: { line: 0, character: 7 } }]);
            expect(provide.mock.calls[0][1].isCancellationRequested).toBe(true);
            expect(apply.mock.calls.map(([, label]) => label)).toEqual(["paste"]);
            expect(document.getDecorationRange(id)).toBeNull();

            const late = list(UPPER);
            answer(late);
            await settle(0);
            expect(late.dispose).toHaveBeenCalledOnce();
            expect(applyEdit).not.toHaveBeenCalled();
            expect(text()).toBe("oneabcx\ntwo");
        });

        it("an edit elsewhere gives up on them too, the cursor staying", async () => {
            deferredProvider();
            pane.paste("abc", false);
            pane.viewState.document.applyEdits([{ range: createRange(1, 3, 1, 3), text: "!" }]);
            await settle(0);
            expect(text()).toBe("oneabc\ntwo!");
        });

        it("an edit given up on is not resolved, and a late resolve is not applied", async () => {
            const provided = Promise.withResolvers<IDocumentPasteEditList | null>();
            const resolved = Promise.withResolvers<DocumentPasteEdit>();
            const resolveDocumentPasteEdit = vi.fn(() => resolved.promise);
            register(() => provided.promise, { resolveDocumentPasteEdit });
            pane.paste("abc", false);
            pane.pushUndo(pane.viewState.type("x"));
            await settle(0);
            provided.resolve(list(UPPER));
            await settle(0);
            expect(resolveDocumentPasteEdit).not.toHaveBeenCalled();

            pane.paste("abc", false);
            await settle(0);
            expect(resolveDocumentPasteEdit).toHaveBeenCalledOnce();
            pane.pushUndo(pane.viewState.type("y"));
            await settle(0);
            resolved.resolve(UPPER);
            await settle(0);
            expect(applyEdit).not.toHaveBeenCalled();
        });

        it("moving the cursor gives up on them; the cursor stays where it went", async () => {
            deferredProvider();
            pane.paste("X\n", true);
            pane.viewState.selections = [createCursorSelection(1, 1)];
            await settle(0);
            expect(text()).toBe("X\none\ntwo");
            expect(pane.viewState.selections).toMatchObject([{ active: { line: 2, character: 1 } }]);
        });

        it("a selection is replaced, unless it was typed over", async () => {
            deferredProvider();
            pane.viewState.selections = [createSelection(0, 0, 0, 3)];
            pane.paste("abc", false);
            pane.viewState.selections = [createCursorSelection(1, 0)];
            await settle(0);
            expect(text()).toBe("abc\ntwo");

            pane.viewState.selections = [createSelection(0, 0, 0, 3)];
            pane.paste("P", false);
            pane.pushUndo(pane.viewState.type("x"));
            await settle(0);
            expect(text()).toBe("Px\ntwo");
        });

        it("a cancelled provider's rejection is not an error", async () => {
            let fail!: (error: Error) => void;
            register(() => new Promise((_resolve, reject) => (fail = reject)));
            pane.paste("abc", false);
            pane.pushUndo(pane.viewState.type("x"));
            await settle(0);
            fail(new Error("cancelled"));
            await settle(0);
            expect(errors).not.toHaveBeenCalled();
            expect(text()).toBe("oneabcx\ntwo");
        });

        it("a cursor event that moved nothing does not", async () => {
            const { answer } = deferredProvider();
            pane.paste("abc", false);
            pane.viewState.selections = [createCursorSelection(1, 0)];
            pane.viewState.selections = [createCursorSelection(0, 3)];
            await settle(0);
            expect(text()).toBe("one\ntwo");
            answer(list(UPPER));
            await settle(0);
            expect(applyEdit).toHaveBeenCalledOnce();
        });

        it("the next paste puts the earlier one in first", async () => {
            const { answer } = deferredProvider();
            pane.paste("1", false);
            pane.paste("2", false);
            expect(text()).toBe("one1\ntwo");
            answer(null);
            await settle(0);
            expect(text()).toBe("one12\ntwo");
        });

        it("the earlier paste leaves the caret after itself, as an ordinary one does", () => {
            deferredProvider();
            pane.viewState.selections = [createSelection(0, 0, 0, 3)];
            pane.paste("1", false);
            pane.paste("2", false);
            expect(text()).toBe("1\ntwo");
            expect(pane.viewState.selections).toMatchObject([
                { anchor: { line: 0, character: 1 }, active: { line: 0, character: 1 } },
            ]);
        });

        it("a paste whose edit failed to apply does not forget the next one", async () => {
            const applied = Promise.withResolvers<boolean>();
            applyEdit.mockReturnValueOnce(applied.promise);
            const next = Promise.withResolvers<IDocumentPasteEditList | null>();
            register(({ dataTransfer }) => (dataTransfer[0][1] === "1" ? Promise.resolve(list(UPPER)) : next.promise));
            pane.paste("1", false);
            await settle(0);
            pane.paste("2", false);
            applied.resolve(false);
            await settle(0);
            expect(text()).toBe("one21\ntwo");
            controller.dispose();
            next.resolve(list(UPPER));
            await settle(0);
            expect(applyEdit).toHaveBeenCalledOnce();
        });

        it("the end of the controller loses no paste, and the later ones are synchronous", () => {
            deferredProvider();
            pane.paste("1", false);
            controller.dispose();
            expect(text()).toBe("one1\ntwo");
            pane.paste("2", false);
            expect(text()).toBe("one12\ntwo");
        });
    });
});
