import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { StyleFlags } from "@tuidom/core/common/styleFlags";
import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { simulateMouse } from "../../../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { createEditorPane, type TextEditorPane } from "../../../../../TestUtils/TextEditorPaneFactory.ts";
import { DeferredPromise } from "../../../../base/common/async.ts";
import type { ICancellationToken } from "../../../../base/common/cancellation.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { LanguageFeatureRegistry } from "../../../../editor/common/languageFeatureRegistry.ts";
import type {
    InlayHint,
    InlayHintLabelPart,
    InlayHintsProvider,
} from "../../../../editor/common/languages/iInlayHintsSource.ts";
import type { RenderedInlayHintLabelPart } from "../../../../editor/contrib/inlayHints/browser/inlayHintsController.ts";

// Gutter: 2 padding + 1 digit + fold margin (3) = 6.
const GUTTER = 6;
const SETTLE_MS = 1000;
const LOCATION = { uri: "file:///defs.ts", range: createRange(0, 0, 0, 4) };
const COMMAND = { id: "cmd", title: "Run" };

describe("EditorComponent — the parts of an inlay hint as links", () => {
    let ws: ITempWorkspace;
    let panes: TextEditorPane[];

    beforeEach(() => {
        vi.useFakeTimers();
        ws = createTempWorkspace({ prefix: "diode-inlay-hints-link-" });
        panes = [];
    });
    afterEach(() => {
        for (const pane of panes) pane.dispose();
        vi.useRealTimers();
        ws.dispose();
    });

    /** One hint before the argument of `f(1)`; on the frame `f(` is columns 0 and 1. */
    async function open(
        label: InlayHint["label"],
        resolveInlayHint?: InlayHintsProvider["resolveInlayHint"],
        rest: Partial<InlayHint> = {},
    ) {
        const providers = new LanguageFeatureRegistry<InlayHintsProvider>();
        const changed = new Emitter<void>();
        providers.register("*", {
            onDidChangeInlayHints: changed.event,
            provideInlayHints: () => ({
                hints: [{ position: { line: 0, character: 2 }, label, ...rest }],
                dispose: () => undefined,
            }),
            resolveInlayHint,
        });
        const file = Uri.file(ws.writeFile("a.ts", "f(1)"));
        const pane = createEditorPane({ inlayHintsProviders: providers, file });
        panes.push(pane);
        const app = TestApp.createWithContent(pane.view, new Size(60, 6));
        const settle = async (): Promise<void> => {
            await vi.advanceTimersByTimeAsync(SETTLE_MS);
            app.render();
        };
        await settle();
        const mouse = async (action: MouseToken["action"], column: number, ctrlKey = false): Promise<void> => {
            simulateMouse(app, action, GUTTER + column, 0, { ctrlKey });
            await vi.advanceTimersByTimeAsync(0);
        };
        const underlined = (): string => {
            app.render();
            return Array.from({ length: 30 }, (_, x) => app.app.screen.getCell(new Point(GUTTER + x, 0)))
                .filter((cell) => (cell.style & StyleFlags.Underline) !== 0)
                .map((cell) => cell.char)
                .join("");
        };
        const clicked: (InlayHintLabelPart | undefined)[] = [];
        pane.onDidClickInlayHintPart((part: RenderedInlayHintLabelPart) => clicked.push(part.part));
        return { pane, app, settle, mouse, underlined, clicked, changed };
    }

    it("a resolve that comes after the pointer has left still makes the part a link for when it returns", async () => {
        const gate = new DeferredPromise<undefined>();
        const { mouse, underlined } = await open([{ label: "left" }], async (hint) => {
            await gate.p;
            return { ...hint, label: [{ label: "left", location: LOCATION }] };
        });
        await mouse("move", 3);
        await mouse("move", 0);
        gate.complete(undefined);
        await vi.advanceTimersByTimeAsync(0);
        expect(underlined()).toBe("");
        await mouse("move", 3);
        expect(underlined()).toBe("left");
    });

    it.each([
        ["a location", { label: "left", location: LOCATION }],
        ["a command", { label: "left", command: COMMAND }],
    ])("only the part with %s is underlined under the pointer, and a Ctrl+click gives it", async (_name, link) => {
        const { mouse, underlined, clicked } = await open([link, { label: ":" }]);
        expect(underlined()).toBe("");
        await mouse("move", 3);
        expect(underlined()).toBe("left");
        await mouse("press", 3, true);
        await mouse("release", 3, true);
        expect(clicked).toEqual([link]);

        await mouse("move", 6);
        expect(underlined()).toBe("");
        await mouse("press", 6, true);
        await mouse("release", 6, true);
        expect(clicked).toHaveLength(1);
    });

    it("a plain string label is not a link", async () => {
        const { mouse, underlined } = await open("left:");
        await mouse("move", 3);
        expect(underlined()).toBe("");
    });

    it("the location that comes with the resolve lights the part up under a still pointer", async () => {
        const gate = new DeferredPromise<undefined>();
        const resolve = vi.fn(async (hint: InlayHint) => {
            await gate.p;
            return { ...hint, label: [{ label: "left", location: LOCATION }] };
        });
        const { mouse, underlined, clicked } = await open([{ label: "left" }], resolve);
        expect(resolve).not.toHaveBeenCalled();
        await mouse("move", 3);
        await mouse("move", 4);
        expect(resolve).toHaveBeenCalledOnce();
        expect(underlined()).toBe("");
        gate.complete(undefined);
        await vi.advanceTimersByTimeAsync(0);
        expect(underlined()).toBe("left");
        await mouse("press", 4, true);
        await mouse("release", 4, true);
        expect(clicked).toEqual([{ label: "left", location: LOCATION }]);
    });

    it("leaving the hint cancels its resolve, coming back asks again", async () => {
        const tokens: ICancellationToken[] = [];
        const { mouse } = await open([{ label: "left" }], async (hint, token) => {
            tokens.push(token);
            await vi.waitUntil(() => token.isCancellationRequested);
            return hint;
        });
        await mouse("move", 3);
        expect(tokens.map((token) => token.isCancellationRequested)).toEqual([false]);
        await mouse("move", 0);
        expect(tokens.map((token) => token.isCancellationRequested)).toEqual([true]);
    });

    it("an insertion of another owner is neither resolved nor given as a hint", async () => {
        const { pane, mouse, clicked } = await open([{ label: "left", location: LOCATION }]);
        const resolve = vi.fn(() => Promise.resolve());
        const attachedData = { item: { resolve } };
        pane.setOwnedInlineInsertions("debug", [{ line: 0, offset: 0, text: "!", attachedData, isLink: true }]);
        await mouse("move", 0);
        await mouse("press", 0, true);
        await mouse("release", 0, true);
        expect(resolve).not.toHaveBeenCalled();
        expect(clicked).toEqual([]);
    });

    it("a new answer of the provider takes the underline away until the next move", async () => {
        const { mouse, underlined, settle, changed } = await open([{ label: "left", location: LOCATION }]);
        await mouse("move", 3);
        changed.fire();
        await settle();
        expect(underlined()).toBe("");
        await mouse("move", 4);
        expect(underlined()).toBe("left");
    });

    it("the hint moved by an edit is no longer under the pointer", async () => {
        const { pane, mouse, underlined } = await open([{ label: "left", location: LOCATION }]);
        await mouse("move", 3);
        pane.viewState.applyEdits([{ range: createRange(0, 0, 0, 0), text: "abcdefgh" }], "test");
        expect(underlined()).toBe("");
    });
});
