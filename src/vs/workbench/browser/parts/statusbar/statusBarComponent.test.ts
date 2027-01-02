import { TUIMouseEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createManagedHover } from "../../../../../TestUtils/managedHover.ts";

import { clickSegment, createStatusBarHarness, statusSegments, statusTexts } from "./statusBarComponent.testUtils.ts";
import { StatusBarRowElement } from "./statusBarRowElement.ts";

describe("StatusBarComponent", () => {
    let savedEnv: NodeJS.ProcessEnv;

    beforeEach(() => {
        savedEnv = { ...process.env };
        // Otherwise, on a host inside tmux/ssh, "ssh,tmux" would leak into the segment.
        delete process.env.TMUX;
        delete process.env.TMUX_PANE;
        delete process.env.SSH_CONNECTION;
        delete process.env.SSH_CLIENT;
        delete process.env.SSH_TTY;
        delete process.env.COLORTERM;
        delete process.env.TERM_PROGRAM;
        process.env.TERM = "xterm-256color";
    });

    afterEach(() => {
        process.env = savedEnv;
    });

    it("view is the status bar row with the statusBar id", () => {
        const { component } = createStatusBarHarness();
        expect(component.view).toBeInstanceOf(StatusBarRowElement);
        expect(component.view.id).toBe("statusBar");
    });

    it("shows only the terminal-environment segment when no file is open", () => {
        const { component } = createStatusBarHarness();

        expect(statusSegments(component.view)).toEqual([{ text: "legacy", side: "left" }]);
    });

    it("shows the cursor position (right-aligned) after a file is opened", () => {
        const { component, source } = createStatusBarHarness();

        source.openEditor();

        expect(statusSegments(component.view)).toEqual([
            { text: "legacy", side: "left" },
            { text: "Ln 1, Col 1", side: "right" },
            { text: "Tab Size: 4", side: "right" },
            { text: "UTF-8", side: "right" },
            { text: "LF", side: "right" },
            // NULL_LANGUAGE_SERVICE has no display names, so the raw id is shown.
            { text: "plaintext", side: "right" },
        ]);
    });

    it("the label id is the entry id with dots and slashes as dashes, so that a selector can name it", () => {
        const { component, statusBarService } = createStatusBarHarness();
        statusBarService.addEntry({ id: "test.ext/item.a", text: "x", alignment: "left", priority: 1000 });
        expect(component.view.leftItems()[0]?.id).toBe("statusBarItem-test-ext-item-a");
    });

    it("does not show the file name or a modified badge", () => {
        const { component, source } = createStatusBarHarness();

        const editor = source.openEditor();
        editor.viewState.type("x");

        const texts = statusTexts(component.view);
        expect(texts).not.toContain("test-statusbar-nofile.txt");
        expect(texts).not.toContain("[Modified]");
    });

    it("omits the cursor position when there is no selection", () => {
        const { component, source } = createStatusBarHarness();

        const editor = source.openEditor();
        editor.viewState.selections = [];

        expect(statusTexts(component.view)).toEqual(["legacy", "Tab Size: 4", "UTF-8", "LF", "plaintext"]);
    });

    it("shows the terminal tier as the first segment", () => {
        const { component } = createStatusBarHarness();
        expect(statusTexts(component.view)[0]).toBe("legacy");
    });

    it("updates the cursor column as text is typed", () => {
        const { component, source } = createStatusBarHarness();

        const editor = source.openEditor();
        editor.viewState.type("x");

        expect(statusTexts(component.view)).toContain("Ln 1, Col 2");
    });

    it("shows the chord hint entry and clears it on dispose", () => {
        const { component, statusBarService } = createStatusBarHarness();

        const hint = statusBarService.addEntry({
            id: "status.chordHint",
            text: "(Ctrl+K) was pressed. Waiting for next key…",
            alignment: "left",
            priority: 50,
        });
        expect(statusTexts(component.view)).toContain("(Ctrl+K) was pressed. Waiting for next key…");

        hint.dispose();
        expect(statusSegments(component.view)).toEqual([{ text: "legacy", side: "left" }]);
    });

    it("keeps the chord hint alongside the cursor position", () => {
        const { component, source, statusBarService } = createStatusBarHarness();
        source.openEditor();

        statusBarService.addEntry({
            id: "status.chordHint",
            text: "(Ctrl+K) waiting…",
            alignment: "left",
            priority: 50,
        });

        const segments = statusSegments(component.view);
        expect(segments).toContainEqual({ text: "(Ctrl+K) waiting…", side: "left" });
        expect(segments).toContainEqual({ text: "Ln 1, Col 1", side: "right" });
    });

    it("tracks the cursor live without an explicit refresh", () => {
        const { component, source } = createStatusBarHarness();

        const editor = source.openEditor();

        // No manual refresh — the cursor-change subscription drives the update.
        editor.viewState.type("abc");

        expect(statusTexts(component.view)).toContain("Ln 1, Col 4");
    });

    it("dispose of the contributions removes their entries", () => {
        const { component, source, editorContribution, terminalContribution } = createStatusBarHarness();
        source.openEditor();

        editorContribution.dispose();
        expect(statusTexts(component.view)).toEqual(["legacy"]);

        terminalContribution.dispose();
        expect(statusTexts(component.view)).toEqual([]);
    });

    it("dispose of the component stops following the service", () => {
        const { component, statusBarService } = createStatusBarHarness();

        component.dispose();
        statusBarService.addEntry({ id: "late", text: "late", alignment: "left", priority: 0 });

        expect(statusTexts(component.view)).toEqual(["legacy"]);
    });

    describe("clicks", () => {
        it("clicking a left entry with onClick calls its callback", () => {
            const { component, statusBarService } = createStatusBarHarness();
            let clicked = 0;
            statusBarService.addEntry({
                id: "left.clickable",
                text: "clickable",
                alignment: "left",
                priority: 10,
                onClick: () => clicked++,
            });

            clickSegment(component.view, "clickable");
            expect(clicked).toBe(1);
        });

        it("an entry without onClick is inert", () => {
            const { component } = createStatusBarHarness();
            expect(() => {
                clickSegment(component.view, "legacy");
            }).not.toThrow();
        });

        it("clickSegment on a missing segment throws", () => {
            const { component } = createStatusBarHarness();
            expect(() => {
                clickSegment(component.view, "no-such-segment");
            }).toThrow('no segment "no-such-segment"');
        });

        it("clicking or entering the label of a removed entry is a no-op (the label stayed in the pool)", () => {
            const hover = createManagedHover();
            const enter = vi.spyOn(hover, "enter");
            const { component, statusBarService } = createStatusBarHarness(undefined, hover);
            let clicked = 0;
            const hint = statusBarService.addEntry({
                id: "left.temp",
                text: "temp",
                alignment: "left",
                priority: 10,
                onClick: () => clicked++,
            });
            const label = component.view
                .getChildren()
                .find(
                    (child): child is TextLabelElement =>
                        child instanceof TextLabelElement && child.getText() === " temp ",
                );
            expect(label).toBeDefined();

            hint.dispose();

            // The label is still in the pool, but its index is past the end of the snapshot.
            label!.dispatchEvent(
                new TUIMouseEvent("click", { button: "left", screenX: 0, screenY: 0, localX: 0, localY: 0 }),
            );
            label!.dispatchEvent(
                new TUIMouseEvent("mouseenter", { button: "none", screenX: 0, screenY: 0, localX: 0, localY: 0 }),
            );
            expect(clicked).toBe(0);
            expect(enter).not.toHaveBeenCalled();
        });
    });

    describe("build-once reconciliation", () => {
        it("cursor movement mutates the existing labels without rebuilding the tree", () => {
            const { component, source } = createStatusBarHarness();
            const editor = source.openEditor();

            const childrenBefore = component.view.getChildren();
            const labelBefore = childrenBefore.find(
                (child): child is TextLabelElement =>
                    child instanceof TextLabelElement && child.getText() === " Ln 1, Col 1 ",
            );
            expect(labelBefore).toBeDefined();

            editor.viewState.type("x");

            expect(component.view.getChildren()).toEqual(childrenBefore);
            expect(labelBefore?.getText()).toBe(" Ln 1, Col 2 ");
        });

        it("adding and removing a segment rebuilds the row, reusing pooled labels", () => {
            const { component, statusBarService } = createStatusBarHarness();
            const countBefore = component.view.getChildren().length;

            const hint = statusBarService.addEntry({ id: "hint", text: "hint", alignment: "left", priority: 50 });
            // No separators: the spacing lives inside the label itself.
            expect(component.view.getChildren().length).toBe(countBefore + 1);
            const labelsAfterAdd = component.view.getChildren();

            hint.dispose();
            expect(component.view.getChildren().length).toBe(countBefore);

            statusBarService.addEntry({ id: "hint2", text: "hint2", alignment: "left", priority: 50 });
            expect(component.view.getChildren()).toEqual(labelsAfterAdd);
        });
    });
});
