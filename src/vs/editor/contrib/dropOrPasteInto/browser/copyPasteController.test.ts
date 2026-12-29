import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEditorPane, type TextEditorPane } from "../../../../../TestUtils/TextEditorPaneFactory.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { setUnexpectedErrorHandler } from "../../../../base/common/errors.ts";
import { inMemoryClipboardMetadata } from "../../../../platform/clipboard/common/clipboardMetadata.ts";
import { createRange } from "../../../common/core/iRange.ts";
import { createCursorSelection, createSelection } from "../../../common/core/iSelection.ts";
import type {
    DataTransferEntries,
    DocumentPasteEdit,
    DocumentPasteEditProvider,
    IDocumentPasteEditList,
    IDocumentPasteEditsRequest,
} from "../../../common/languages/iDocumentPasteEditSource.ts";
import type { BulkEdit } from "../../../common/languages/workspaceEdit.ts";
import { LanguageFeaturesService } from "../../../common/services/languageFeaturesService.ts";

import { CopyPasteController, type IPasteAsUi } from "./copyPasteController.ts";

const UPPER: DocumentPasteEdit = { title: "Upper", kind: "upper", insertText: "ABC" };

describe("CopyPasteController", () => {
    let pane: TextEditorPane;
    let features: LanguageFeaturesService;
    let controller: CopyPasteController;
    let enabled: boolean;
    let preferences: readonly string[];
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
            copyMimeTypes: [],
            pasteMimeTypes: ["text/plain"],
            providedPasteEditKinds: [],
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
        preferences = [];
        errors.mockReset();
        setUnexpectedErrorHandler(errors);
        applyEdit.mockReset().mockResolvedValue(true);
        controller = new CopyPasteController(pane, {
            providers: features.documentPasteEditProvider,
            isEnabled: () => enabled,
            preferences: () => preferences,
            applyEdit,
        });
    });

    afterEach(() => {
        controller.dispose();
        pane.dispose();
        inMemoryClipboardMetadata.set("", { id: "", isFromEmptySelection: false });
        setUnexpectedErrorHandler((error) => {
            console.error(error);
        });
    });

    describe("the fast path is synchronous and asks nobody", () => {
        it("without providers, keeping pasteOnNewLine", () => {
            const lookup = vi.spyOn(inMemoryClipboardMetadata, "get");
            pane.paste("X\n", true);
            expect(text()).toBe("X\none\ntwo");
            pane.paste("Y\n", false);
            expect(text()).toBe("X\noneY\n\ntwo");
            // Not a scan of a large text for nothing.
            expect(lookup).not.toHaveBeenCalled();
            lookup.mockRestore();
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
            triggerKind: 0,
        });
        const edits = ranges.map((range) => ({ range, text: "ABC$0", insertAsSnippet: true }));
        expect(applyEdit.mock.calls).toEqual([[[{ resource: pane.uri.toString(), edits }], "Upper"]]);
        expect(text()).toBe("one\ntwo");
        expect(answer.dispose).toHaveBeenCalledOnce();
    });

    it("text copied here comes with vscode-editor-data, which a provider may ask for", async () => {
        inMemoryClipboardMetadata.set("abc", { id: "copy", isFromEmptySelection: true });
        const provide = vi.fn((_request: IDocumentPasteEditsRequest) => Promise.resolve(null));
        register(provide, { pasteMimeTypes: ["vscode-editor-data"] });
        pane.paste("abc", false);
        await settle(0);
        const [plain, [mimeType, data]] = provide.mock.calls[0][0].dataTransfer;
        expect(plain).toEqual(["text/plain", "abc"]);
        expect(mimeType).toBe("vscode-editor-data");
        expect(JSON.parse(data)).toEqual({
            version: 1,
            id: "copy",
            isFromEmptySelection: true,
            multicursorText: null,
            mode: null,
        });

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

    describe("editor.pasteAs.preferences", () => {
        it("the first kind that has an edit wins, and it covers the kinds within it", async () => {
            register(() => Promise.resolve(list(UPPER, { ...UPPER, title: "Lower", kind: "case.lower" })));
            preferences = ["none", "case", "upper"];
            pane.paste("abc", false);
            await settle(0);
            expect(applyEdit.mock.calls.map(([, label]) => label)).toEqual(["Lower"]);
        });

        it("nothing preferred is there: the first edit", async () => {
            register(() => Promise.resolve(list(UPPER, { ...UPPER, title: "Second" })));
            preferences = ["none"];
            pane.paste("abc", false);
            await settle(0);
            expect(applyEdit.mock.calls.map(([, label]) => label)).toEqual(["Upper"]);
        });

        it("the plain text may be preferred", async () => {
            register(() => Promise.resolve(list(UPPER)));
            preferences = ["text"];
            pane.paste("abc", false);
            await settle(0);
            expect(applyEdit).not.toHaveBeenCalled();
            expect(text()).toBe("oneabc\ntwo");
        });
    });

    describe("Paste As", () => {
        const PASTE = { text: "abc", pasteOnNewLine: false };
        const TEXT = { title: "Insert Plain Text", kind: "text.plain", insertText: "abc" };
        const notify = vi.fn<(message: string) => void>();
        const pick = vi.fn<IPasteAsUi["pick"]>();
        const ui = { pick, notify };

        beforeEach(() => {
            notify.mockReset();
            pick.mockReset().mockResolvedValue(undefined);
        });

        it("offers the edits of all providers and the plain text, with the setting off too; the picked one goes in", async () => {
            enabled = false;
            const provide = vi.fn((_request: IDocumentPasteEditsRequest) => Promise.resolve(list(UPPER)));
            register(provide);
            pick.mockImplementation((edits) => Promise.resolve(edits[0]));
            await controller.pasteAs(PASTE, ui);
            expect(provide.mock.calls[0][0]).toMatchObject({ triggerKind: 1, dataTransfer: [["text/plain", "abc"]] });
            expect(provide.mock.calls[0][0].only).toBeUndefined();
            expect(pick.mock.calls).toEqual([[[UPPER, TEXT]]]);
            expect(applyEdit.mock.calls.map(([, label]) => label)).toEqual(["Upper"]);
            expect(text()).toBe("one\ntwo");
        });

        it("the plain text is offered without any provider and goes in as an ordinary paste", async () => {
            pick.mockImplementation((edits) => Promise.resolve(edits[0]));
            await controller.pasteAs({ text: "  X\n", pasteOnNewLine: true }, ui);
            expect(text()).toBe("  X\none\ntwo");
            expect(applyEdit).not.toHaveBeenCalled();
            pane.undo();
            expect(text()).toBe("one\ntwo");
        });

        it("nothing picked: nothing pasted, and the next paste is on its own", async () => {
            await controller.pasteAs(PASTE, ui);
            expect(text()).toBe("one\ntwo");
            pane.paste("abc", false);
            expect(text()).toBe("oneabc\ntwo");
        });

        it("nothing picked: the provider hears that its edits are not needed", async () => {
            const { provide, answer } = deferredProvider();
            answer(list(UPPER));
            await controller.pasteAs(PASTE, ui);
            expect(pick).toHaveBeenCalledOnce();
            expect(provide.mock.calls[0][1].isCancellationRequested).toBe(true);
        });

        it("a kind asks only the providers that named one within it, and takes the first such edit", async () => {
            const other = vi.fn(() => Promise.resolve(list(UPPER)));
            register(other, { providedPasteEditKinds: ["upper"] });
            const lower = { ...UPPER, title: "Lower", kind: "case.lower" };
            const provide = vi.fn((_request: IDocumentPasteEditsRequest) => Promise.resolve(list(UPPER, lower)));
            register(provide, { providedPasteEditKinds: ["x", "case.lower"] });
            await controller.pasteAs(PASTE, ui, { kind: "case" });
            expect(provide.mock.calls[0][0]).toMatchObject({ triggerKind: 1, only: "case" });
            expect(other).not.toHaveBeenCalled();
            expect(pick).not.toHaveBeenCalled();
            expect(notify).not.toHaveBeenCalled();
            expect(applyEdit.mock.calls.map(([, label]) => label)).toEqual(["Lower"]);
        });

        it.each([
            [["none"], "none"],
            [["none", "never"], "none, never"],
            [[], "empty"],
        ])("no edit of %j: a message instead of a paste", async (kinds, named) => {
            register(() => Promise.resolve(list(UPPER)), { providedPasteEditKinds: ["upper"] });
            await controller.pasteAs(PASTE, ui, { preferences: kinds });
            expect(notify.mock.calls).toEqual([[`No paste edits for '${named}' found`]]);
            expect(applyEdit).not.toHaveBeenCalled();
            expect(text()).toBe("one\ntwo");
        });

        it("the picked edit is resolved; a failure of it pastes nothing", async () => {
            const error = new Error("boom");
            const resolve = vi.fn((edit: DocumentPasteEdit) => Promise.resolve({ ...edit, insertText: "late" }));
            register(() => Promise.resolve(list(UPPER)), { resolveDocumentPasteEdit: resolve });
            pick.mockImplementation((edits) => Promise.resolve(edits[0]));
            await controller.pasteAs(PASTE, ui);
            expect(applyEdit.mock.calls[0][0]).toMatchObject([{ edits: [{ text: "late$0" }] }]);
            resolve.mockRejectedValue(error);
            await controller.pasteAs(PASTE, ui);
            expect(applyEdit).toHaveBeenCalledOnce();
            expect(errors).toHaveBeenCalledWith(error);
            expect(text()).toBe("one\ntwo");
        });

        it("Paste as Text asks no provider", async () => {
            const { provide } = deferredProvider();
            await controller.pasteAsText(PASTE);
            expect(provide).not.toHaveBeenCalled();
            expect(text()).toBe("oneabc\ntwo");
        });

        it("nothing happens in a read-only editor", async () => {
            vi.spyOn(pane, "readOnly", "get").mockReturnValue(true);
            await controller.pasteAs(PASTE, ui);
            expect(pick).not.toHaveBeenCalled();
        });

        it("an edit meanwhile drops the paste: the user is not asked, and a late pick changes nothing", async () => {
            const { answer } = deferredProvider();
            const slow = controller.pasteAs(PASTE, ui);
            pane.pushUndo(pane.viewState.type("x"));
            answer(list(UPPER));
            await slow;
            expect(pick).not.toHaveBeenCalled();

            pick.mockImplementation(async (edits) => {
                pane.pushUndo(pane.viewState.type("y"));
                await settle(0);
                return edits[0];
            });
            await controller.pasteAs(PASTE, ui);
            expect(applyEdit).not.toHaveBeenCalled();
            expect(text()).toBe("onexy\ntwo");
        });

        it("puts in the automatic paste it finds unfinished, and gives way to the next one", async () => {
            const { answer } = deferredProvider();
            pane.paste("1", false);
            const asked = controller.pasteAs(PASTE, ui);
            expect(text()).toBe("one1\ntwo");
            pane.paste("2", false);
            answer(null);
            await asked;
            await settle(0);
            expect(pick).not.toHaveBeenCalled();
            expect(text()).toBe("one12\ntwo");
        });
    });

    describe("prepareDocumentPaste", () => {
        const DEMO = "application/x-demo";
        const RANGES = [createRange(0, 0, 0, 3)];
        type Prepare = NonNullable<DocumentPasteEditProvider["prepareDocumentPaste"]>;
        let copies = 0;

        function copy(copied: string): void {
            const id = `copy-${String(++copies)}`;
            inMemoryClipboardMetadata.set(copied, { id, isFromEmptySelection: false });
            pane.notifyCopy({ id, sourceRanges: RANGES });
        }

        /** Copies and pastes {@link DEMO}; answers a paste with nothing. */
        function registerDemo(prepare: Prepare, extra: Partial<DocumentPasteEditProvider> = {}) {
            const provide = vi.fn((_request: IDocumentPasteEditsRequest) => Promise.resolve(null));
            const prepareDocumentPaste = vi.fn(prepare);
            register(provide, { copyMimeTypes: [DEMO], pasteMimeTypes: [DEMO], prepareDocumentPaste, ...extra });
            return { provide, prepare: prepareDocumentPaste };
        }

        const demo =
            (value: string): Prepare =>
            () =>
                Promise.resolve([[DEMO, value, `id-${value}`]]);

        async function pasted(what: string): Promise<void> {
            pane.paste(what, false);
            await settle(0);
        }

        it("is asked about the copied ranges, and its items come with a paste of that text only", async () => {
            const { provide, prepare } = registerDemo(demo("a"));
            copy("one");
            expect(prepare.mock.calls[0][0]).toEqual({
                uri: pane.uri.toString(),
                languageId: pane.languageId,
                versionId: pane.viewState.document.versionId,
                ranges: RANGES,
            });

            await pasted("foreign");
            expect(provide).not.toHaveBeenCalled();
            expect(text()).toBe("oneforeign\ntwo");

            await pasted("one");
            expect(provide.mock.calls[0][0].dataTransfer).toEqual([
                ["text/plain", "one"],
                ["vscode-editor-data", expect.any(String)],
                [DEMO, "a", "id-a"],
            ]);
            expect(text()).toBe("oneforeignone\ntwo");
        });

        it("the copy is one for all editors", async () => {
            registerDemo(demo("a"));
            copy("one");
            controller.dispose();
            const next = createEditorPane();
            const second = new CopyPasteController(next, {
                providers: features.documentPasteEditProvider,
                isEnabled: () => true,
                preferences: () => [],
                applyEdit,
            });
            const provide = vi.fn((_request: IDocumentPasteEditsRequest) => Promise.resolve(null));
            register(provide, { pasteMimeTypes: [DEMO] });
            next.paste("one", false);
            await settle(0);
            expect(provide.mock.calls[0][0].dataTransfer).toContainEqual([DEMO, "a", "id-a"]);
            second.dispose();
            next.dispose();
        });

        it("with the setting off nobody is asked", () => {
            const { prepare } = registerDemo(demo("a"));
            enabled = false;
            copy("one");
            expect(prepare).not.toHaveBeenCalled();
        });

        it("a copy that no provider prepared cancels the earlier one and brings nothing of it", async () => {
            const { provide, prepare } = registerDemo(demo("a"));
            copy("one");
            enabled = false;
            copy("one");
            expect(prepare.mock.calls[0][1].isCancellationRequested).toBe(true);
            enabled = true;
            await pasted("one");
            expect(text()).toBe("oneone\ntwo");
            expect(provide).not.toHaveBeenCalled();
        });

        it("the next copy cancels the earlier one, whose failure is then no error", async () => {
            let fail!: (error: Error) => void;
            const { provide, prepare } = registerDemo(demo("b"));
            prepare.mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)));
            copy("one");
            const [, token] = prepare.mock.calls[0];
            expect(token.isCancellationRequested).toBe(false);
            copy("two");
            expect(token.isCancellationRequested).toBe(true);
            expect(prepare.mock.calls[1][1].isCancellationRequested).toBe(false);
            fail(new Error("cancelled"));
            await pasted("two");
            expect(errors).not.toHaveBeenCalled();
            expect(provide.mock.calls[0][0].dataTransfer).toContainEqual([DEMO, "b", "id-b"]);
        });

        it("a failure is reported and costs the others nothing; who has none of its types is not asked", async () => {
            const error = new Error("boom");
            registerDemo(() => Promise.reject(error));
            const { provide } = registerDemo(demo("a"));
            register(() => Promise.resolve(null), { pasteMimeTypes: [] });
            const missing = registerDemo(() => Promise.resolve(null), {
                copyMimeTypes: ["application/x-none"],
                pasteMimeTypes: ["application/x-none"],
            });
            copy("one");
            await pasted("one");
            expect(errors.mock.calls).toEqual([[error]]);
            expect(provide).toHaveBeenCalledOnce();
            expect(provide.mock.calls[0][0].dataTransfer.map(([mimeType]) => mimeType)).toEqual([
                "text/plain",
                "vscode-editor-data",
                DEMO,
            ]);
            expect(missing.provide).not.toHaveBeenCalled();
            expect(text()).toBe("oneone\ntwo");
        });

        it("the item of the provider with the higher priority wins", async () => {
            const last = registerDemo(demo("low"));
            registerDemo(demo("high"));
            copy("one");
            await pasted("one");
            expect(last.provide.mock.calls[0][0].dataTransfer.filter(([mimeType]) => mimeType === DEMO)).toEqual([
                [DEMO, "high", "id-high"],
            ]);
        });

        it("a paste waits only for the copies its providers have a use for", async () => {
            registerDemo(() => new Promise(() => undefined), { copyMimeTypes: ["application/x-slow"] });
            registerDemo(() => new Promise(() => undefined), { copyMimeTypes: [] });
            const { provide } = registerDemo(demo("a"));
            copy("one");
            await pasted("one");
            expect(provide).toHaveBeenCalledOnce();
        });

        it("a paste given up on while the copy is not ready asks nobody", async () => {
            const { promise, resolve } = Promise.withResolvers<DataTransferEntries | null>();
            const { provide } = registerDemo(() => promise);
            copy("one");
            await pasted("one");
            expect(text()).toBe("one\ntwo");
            pane.pushUndo(pane.viewState.type("x"));
            await settle(0);
            expect(text()).toBe("oneonex\ntwo");
            resolve([[DEMO, "a"]]);
            await settle(0);
            expect(provide).not.toHaveBeenCalled();
            expect(text()).toBe("oneonex\ntwo");
        });

        it("a text replaced on copy is the one the plain paste inserts, as upstream", async () => {
            registerDemo(() => Promise.resolve([["text/plain", "ONE"]]), {
                copyMimeTypes: ["text/plain"],
                pasteMimeTypes: ["text/plain"],
            });
            copy("one");
            await pasted("one");
            expect(text()).toBe("oneONE\ntwo");
        });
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
            expect(text()).toBe("oneabcxabcy\ntwo");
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
