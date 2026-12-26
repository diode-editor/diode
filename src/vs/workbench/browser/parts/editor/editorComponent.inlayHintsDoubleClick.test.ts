import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { simulateClick } from "../../../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { createEditorPane, type TextEditorPane } from "../../../../../TestUtils/TextEditorPaneFactory.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { LanguageFeatureRegistry } from "../../../../editor/common/languageFeatureRegistry.ts";
import type { InlayHint, InlayHintsProvider } from "../../../../editor/common/languages/iInlayHintsSource.ts";
import { DEFAULT_INLAY_HINTS_OPTIONS } from "../../../../editor/contrib/inlayHints/browser/inlayHintsController.ts";

// Gutter: 2 padding + 1 digit + fold margin (3) = 6.
const GUTTER = 6;
/** Past the longest recompute delay. */
const SETTLE_MS = 1000;

const TYPE_EDIT = { range: createRange(0, 5, 0, 5), text: ": number" };

describe("EditorComponent — double click on an inlay hint", () => {
    let ws: ITempWorkspace;
    let panes: TextEditorPane[];

    beforeEach(() => {
        vi.useFakeTimers();
        ws = createTempWorkspace({ prefix: "diode-inlay-hints-dblclick-" });
        panes = [];
    });
    afterEach(() => {
        for (const pane of panes) pane.dispose();
        vi.useRealTimers();
        ws.dispose();
    });

    /** `hintsFor` is asked with the current text, like a language server. */
    async function open(
        content: string,
        hintsFor: (text: string) => readonly InlayHint[],
        resolveInlayHint?: InlayHintsProvider["resolveInlayHint"],
    ) {
        const providers = new LanguageFeatureRegistry<InlayHintsProvider>();
        const provideInlayHints = vi.fn<InlayHintsProvider["provideInlayHints"]>((model) => ({
            hints: hintsFor(model.document.getText()),
            dispose: () => undefined,
        }));
        providers.register("*", { provideInlayHints, resolveInlayHint });
        const pane = createEditorPane({
            inlayHintsProviders: providers,
            file: Uri.file(ws.writeFile("a.ts", content)),
        });
        panes.push(pane);
        const app = TestApp.createWithContent(pane.view, new Size(60, 6));
        const row = (): string => {
            app.render();
            return app.backend.getTextAt(new Point(GUTTER, 0), 60 - GUTTER).trimEnd();
        };
        const settle = () => vi.advanceTimersByTimeAsync(SETTLE_MS);
        await settle();
        /** On the first cell of `text` as drawn. */
        const doubleClick = async (text: string): Promise<void> => {
            const x = GUTTER + row().indexOf(text);
            simulateClick(app, x, 0);
            simulateClick(app, x, 0);
            await vi.advanceTimersByTimeAsync(0);
        };
        return { pane, app, row, settle, doubleClick, provideInlayHints };
    }

    const typeHint =
        (rest: Partial<InlayHint> = { textEdits: [TYPE_EDIT] }) =>
        (text: string): readonly InlayHint[] =>
            text.includes(":") ? [] : [{ position: { line: 0, character: 5 }, label: ": number", ...rest }];

    it("the hint becomes text, is asked again at once and is gone; one undo takes it back", async () => {
        const { pane, row, settle, doubleClick, provideInlayHints } = await open("let x = 1", typeHint());
        expect(row()).toBe("let x: number = 1");
        const asked = provideInlayHints.mock.calls.length;
        await doubleClick(": number");
        // No time has passed since the click: no debounce.
        expect(provideInlayHints).toHaveBeenCalledTimes(asked + 1);
        expect(pane.getText()).toBe("let x: number = 1");
        expect(row()).toBe("let x: number = 1");
        expect(pane.viewState.getSelectedText()).toBe("");

        pane.undo();
        expect(pane.getText()).toBe("let x = 1");
        await settle();
        expect(row()).toBe("let x: number = 1");
    });

    it("several edits are one undo step", async () => {
        const textEdits = [TYPE_EDIT, { range: createRange(0, 0, 0, 3), text: "const" }];
        const { pane, doubleClick } = await open("let x = 1", typeHint({ textEdits }));
        await doubleClick(": number");
        expect(pane.getText()).toBe("const x: number = 1");
        pane.undo();
        expect(pane.getText()).toBe("let x = 1");
    });

    it.each([
        ["no textEdits", undefined],
        ["empty textEdits", []],
    ])("a hint with %s: nothing is edited, selected or asked", async (_name, textEdits) => {
        const { pane, row, settle, doubleClick, provideInlayHints } = await open("let x = 1", typeHint({ textEdits }));
        const asked = provideInlayHints.mock.calls.length;
        await doubleClick(": number");
        await settle();
        expect(pane.getText()).toBe("let x = 1");
        expect(row()).toBe("let x: number = 1");
        expect(pane.viewState.getSelectedText()).toBe("");
        expect(provideInlayHints).toHaveBeenCalledTimes(asked);
    });

    it("textEdits absent from the answer come from the resolve", async () => {
        const { pane, doubleClick } = await open("let x = 1", typeHint({}), (hint) =>
            Promise.resolve({ ...hint, textEdits: [TYPE_EDIT] }),
        );
        await doubleClick(": number");
        expect(pane.getText()).toBe("let x: number = 1");
    });

    it("every part of the label is a target; the provider's padding is the text's", async () => {
        const rest = { label: [{ label: ":" }, { label: "num" }], paddingLeft: true, textEdits: [TYPE_EDIT] };
        const first = await open("let x = 1", typeHint(rest));
        expect(first.row()).toBe("let x :num = 1");
        await first.doubleClick(" :num");
        expect(first.pane.getText()).toBe("let x = 1");
        expect(first.pane.viewState.getSelectedText()).toBe("x");
        await first.doubleClick("num");
        expect(first.pane.getText()).toBe("let x: number = 1");

        const second = await open("let x = 1", typeHint(rest));
        await second.doubleClick(":num");
        expect(second.pane.getText()).toBe("let x: number = 1");
    });

    it("the padding of editor.inlayHints.padding belongs to the outer parts", async () => {
        const rest = { label: [{ label: ":" }, { label: "num" }], textEdits: [TYPE_EDIT] };
        for (const [cells, x] of [
            ["left", 5],
            ["right", 10],
        ] as const) {
            const { pane, app, row } = await open("let x = 1", typeHint(rest));
            pane.setInlayHints({ ...DEFAULT_INLAY_HINTS_OPTIONS, padding: true });
            expect(row()).toBe("let x :num  = 1");
            simulateClick(app, GUTTER + x, 0);
            simulateClick(app, GUTTER + x, 0);
            await vi.advanceTimersByTimeAsync(0);
            expect(pane.getText(), cells).toBe("let x: number = 1");
        }
    });

    it("maximumLength cuts inside a part and drops the later parts", async () => {
        const label = [{ label: "ab" }, { label: "cde" }, { label: "fg" }];
        const { pane, row } = await open("let x = 1", typeHint({ label }));
        for (const [maximumLength, shown] of [
            [7, "abcdefg"],
            [5, "abcde…"],
            [4, "abcd…"],
            [2, "ab…"],
            [1, "a…"],
        ] as const) {
            pane.setInlayHints({ ...DEFAULT_INLAY_HINTS_OPTIONS, maximumLength });
            expect(row()).toBe(`let x${shown} = 1`);
        }
    });

    it("a read-only editor is not edited", async () => {
        const { pane, doubleClick } = await open("let x = 1", typeHint());
        pane.readOnly = true;
        await doubleClick(": number");
        expect(pane.getText()).toBe("let x = 1");
    });

    it("an edit before the click or during the resolve: the edits describe the old text and are dropped", async () => {
        let finish: () => void = () => undefined;
        const { pane, row, settle, doubleClick } = await open(
            "let x = 1",
            typeHint(),
            (hint) =>
                new Promise(
                    (resolve) =>
                        (finish = () => {
                            resolve(hint);
                        }),
                ),
        );
        await doubleClick(": number");
        pane.goToPosition(0, 0);
        pane.viewState.type(" ");
        finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(pane.getText()).toBe(" let x = 1");

        await doubleClick(": number");
        finish();
        await settle();
        expect(pane.getText()).toBe(" let x = 1");
        expect(row()).toContain(": number");
    });

    it("closed during the resolve: the document, open elsewhere, is not edited", async () => {
        let finish: () => void = () => undefined;
        const { pane, doubleClick } = await open(
            "let x = 1",
            typeHint(),
            (hint) =>
                new Promise(
                    (resolve) =>
                        (finish = () => {
                            resolve(hint);
                        }),
                ),
        );
        await doubleClick(": number");
        const { document } = pane.model;
        pane.dispose();
        panes = [];
        finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(document.getText()).toBe("let x = 1");
    });

    it("the pointer over a hint keeps the default shape", async () => {
        const { app } = await open("let x = 1", typeHint());
        const token = { shiftKey: false, altKey: false, ctrlKey: false, raw: "" };
        app.backend.simulateMouse({ kind: "mouse", button: "none", action: "move", x: GUTTER + 7, y: 1, ...token });
        expect(app.backend.pointerShape).toBe("default");
    });
});
