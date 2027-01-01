import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { popupLine } from "../../../../../TestUtils/managedHover.ts";
import { simulateClick, simulateMouse } from "../../../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { Emitter } from "../../../../base/common/event.ts";
import type { CodeLensCommand } from "../../../../editor/common/languages/iCodeLensSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import { ManagedHoverServiceDIToken } from "../../../services/hover/browser/managedHoverService.ts";

/** Past the debounces of the provide and the resolve. */
const SETTLE_MS = 1000;
/** The default of `workbench.hover.delay`. */
const DELAY_MS = 500;

const RUN: CodeLensCommand = { id: "demo.run", title: "Run", tooltip: "Run this test" };
const BARE: CodeLensCommand = { id: "demo.bare", title: "Bare" };
const LABEL: CodeLensCommand = { id: "", title: "Label", tooltip: "Only a label" };

// The whole workbench: the lens of a tab's editor → the mouse → the window's popup on the frame.
describe("the tooltip of a code lens command", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    /** What the provider answers, by line. */
    let lenses: ReadonlyMap<number, readonly CodeLensCommand[]>;
    let changed: Emitter<void>;

    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        const text = Array.from({ length: 60 }, (_, i) => `text${String(i)} ${"x".repeat(100)}`).join("\n");
        ws = createTempWorkspace({
            prefix: "diode-lens-hover-",
            files: { "a.ts": text, "b.txt": "other file\n", "c.ts": text },
        });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            openFile: ws.path("a.ts"),
            focusEditor: true,
            size: new Size(90, 24),
            configurationService: createTestConfigurationService(),
        });
        lenses = new Map([[2, [RUN, BARE, LABEL]]]);
        changed = new Emitter<void>();
        h.container.get(LanguageFeaturesServiceDIToken).codeLensProvider.register("*", {
            onDidChange: changed.event,
            provideCodeLenses: (model) => ({
                lenses: !model.uri.toString().endsWith(".ts")
                    ? []
                    : [...lenses].flatMap(([line, commands]) =>
                          commands.map((command, character) => ({
                              range: { start: { line, character }, end: { line, character: character + 1 } },
                              command,
                          })),
                      ),
                dispose: () => undefined,
            }),
        });
        await vi.advanceTimersByTimeAsync(SETTLE_MS);
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
        vi.useRealTimers();
    });

    const popup = (): string | null => popupLine(h.testApp, h.container.get(ManagedHoverServiceDIToken));

    function cellOf(needle: string): { x: number; y: number } {
        h.testApp.render();
        const rows = h.testApp.backend.screenToString().split("\n");
        const y = rows.findIndex((row) => row.includes(needle));
        if (y < 0) throw new Error(`"${needle}" is not on the frame`);
        return { x: rows[y].indexOf(needle), y };
    }

    function moveTo(needle: string, dx = 0): void {
        const { x, y } = cellOf(needle);
        simulateMouse(h.testApp, "move", x + dx, y);
    }

    function rest(needle: string): void {
        moveTo(needle);
        vi.advanceTimersByTime(DELAY_MS);
    }

    async function answer(next: readonly CodeLensCommand[]): Promise<void> {
        lenses = new Map([[2, next]]);
        changed.fire();
        await vi.advanceTimersByTimeAsync(SETTLE_MS);
    }

    it("[api:Command.tooltip] [api:languages.registerCodeLensProvider] opens after workbench.hover.delay under the command", () => {
        const { x, y } = cellOf("Run | Bare");
        moveTo("Run", 2);
        vi.advanceTimersByTime(DELAY_MS - 1);
        expect(popup()).toBeNull();

        vi.advanceTimersByTime(1);
        expect(popup()).toBe("Run this test");
        const { view } = h.container.get(ManagedHoverServiceDIToken);
        expect(view.globalPosition).toMatchObject({ x, y: y + 1 });
    });

    it("[api:Command.tooltip] a command without a tooltip shows nothing and closes its neighbor's", () => {
        rest("Run");
        expect(popup()).toBe("Run this test");
        rest("Bare");
        expect(popup()).toBeNull();
    });

    it("an empty tooltip shows nothing", async () => {
        await answer([{ ...RUN, tooltip: "" }]);
        rest("Run");
        expect(popup()).toBeNull();
    });

    it("[api:Command.tooltip] a command without an id shows its tooltip, at its own title", () => {
        const { x } = cellOf("Label");
        rest("Label");
        expect(popup()).toBe("Only a label");
        expect(h.container.get(ManagedHoverServiceDIToken).view.globalPosition.x).toBe(x);
    });

    it("moves inside the title neither close the popup nor start the delay anew", () => {
        moveTo("Run");
        vi.advanceTimersByTime(DELAY_MS - 1);
        moveTo("Run", 1);
        vi.advanceTimersByTime(1);
        expect(popup()).toBe("Run this test");
        moveTo("Run", 2);
        expect(popup()).toBe("Run this test");
    });

    it("the separator closes it, so does leaving the editor", () => {
        rest("Run");
        moveTo(" | Bare", 1);
        expect(popup()).toBeNull();

        rest("Run");
        expect(popup()).toBe("Run this test");
        simulateMouse(h.testApp, "move", 0, 0);
        expect(popup()).toBeNull();
    });

    it.each(["left", "right"] as const)("a %s press closes it until the mouse comes to a command again", (button) => {
        const { x, y } = cellOf("Run");
        rest("Run");
        simulateMouse(h.testApp, "press", x, y, { button });
        expect(popup()).toBeNull();
        simulateMouse(h.testApp, "release", x, y, { button });
        h.testApp.sendKey("Escape");

        moveTo("Run", 1);
        vi.advanceTimersByTime(DELAY_MS);
        expect(popup()).toBeNull();

        rest("Label");
        expect(popup()).toBe("Only a label");
        rest("Run");
        expect(popup()).toBe("Run this test");
    });

    it("a key with no binding closes it", () => {
        rest("Run");
        h.testApp.sendKey("z");
        expect(popup()).toBeNull();
    });

    it("a scroll closes it, even with another command coming under the mouse, until the mouse moves", async () => {
        // Three rows of text apart, a wheel step.
        lenses = new Map([
            [2, [RUN]],
            [4, [{ ...RUN, tooltip: "Run another test" }]],
        ]);
        changed.fire();
        await vi.advanceTimersByTimeAsync(SETTLE_MS);
        const { x, y } = cellOf("Run");
        rest("Run");
        expect(popup()).toBe("Run this test");

        simulateMouse(h.testApp, "scroll-down", x, y, { button: "none" });
        expect(cellOf("Run")).toEqual({ x, y });
        vi.advanceTimersByTime(SETTLE_MS);
        expect(popup()).toBeNull();

        simulateMouse(h.testApp, "move", x + 1, y);
        vi.advanceTimersByTime(DELAY_MS);
        expect(popup()).toBe("Run another test");
    });

    it("a horizontal scroll that leaves the mouse on the command closes it too; then it opens at the visible part", () => {
        const { x, y } = cellOf("Run");
        rest("Run");
        h.activeEditor().viewState.scrollLeft = 1;
        expect(popup()).toBeNull();

        simulateMouse(h.testApp, "move", x + 1, y);
        vi.advanceTimersByTime(DELAY_MS);
        expect(popup()).toBe("Run this test");
        expect(h.container.get(ManagedHoverServiceDIToken).view.globalPosition.x).toBe(x);

        // "un | Bare": the second title starts one column to the left of where it was.
        const bare = cellOf("Label");
        rest("Label");
        expect(h.container.get(ManagedHoverServiceDIToken).view.globalPosition.x).toBe(bare.x);
    });

    it("new lenses under the resting mouse replace the open tooltip, or close it when there is none", async () => {
        rest("Run");
        await answer([{ ...RUN, tooltip: "Runs it now" }]);
        expect(popup()).toBe("Runs it now");

        await answer([{ ...RUN, tooltip: undefined }]);
        expect(popup()).toBeNull();
    });

    it("another command coming under the resting mouse takes the popup to its own title", async () => {
        moveTo("Bare", 3);
        await answer([RUN, { ...BARE, tooltip: "Bare tip" }]);
        moveTo("Bare", 2);
        vi.advanceTimersByTime(DELAY_MS);
        expect(popup()).toBe("Bare tip");

        // The title is one column to the left, the mouse is still on it.
        await answer([
            { ...RUN, title: "Ru" },
            { ...BARE, tooltip: "Moved tip" },
        ]);
        const { x } = cellOf("Bare");
        expect(popup()).toBe("Moved tip");
        expect(h.container.get(ManagedHoverServiceDIToken).view.globalPosition.x).toBe(x);
    });

    it("the command gone from under the resting mouse closes it; it does not come back by itself", async () => {
        rest("Run");
        await answer([]);
        expect(popup()).toBeNull();
        await answer([RUN]);
        expect(popup()).toBeNull();

        rest("Run");
        expect(popup()).toBe("Run this test");
    });

    it("new lenses before the delay is over: the tooltip of the command that is there when it is", async () => {
        changed.fire();
        await vi.advanceTimersByTimeAsync(0);
        lenses = new Map([[2, [{ ...RUN, tooltip: "Newer" }]]]);
        moveTo("Run");
        // The provide's debounce is shorter than the hover's delay.
        await vi.advanceTimersByTimeAsync(DELAY_MS);
        expect(popup()).toBe("Newer");
    });

    it("new lenses don't bring back what a press closed; the next move does", async () => {
        const { x, y } = cellOf("Run");
        rest("Run");
        simulateClick(h.testApp, x, y);
        await answer([{ ...RUN, tooltip: "After the run" }]);
        expect(popup()).toBeNull();

        moveTo("Run", 1);
        vi.advanceTimersByTime(DELAY_MS);
        expect(popup()).toBe("After the run");
    });

    it("a view change that leaves the text in its place neither cancels a pending tooltip nor closes an open one", () => {
        const { viewState } = h.activeEditor();
        // The folds of the file come some time after it opens, with the mouse already resting on the lens.
        moveTo("Run");
        viewState.setFoldingRegions([{ startLine: 10, endLine: 12, isCollapsed: false }]);
        vi.advanceTimersByTime(DELAY_MS);
        expect(popup()).toBe("Run this test");

        viewState.setFoldingRegions([{ startLine: 10, endLine: 12, isCollapsed: true }]);
        expect(popup()).toBe("Run this test");
    });

    it("an edit made below, not by a key, keeps it open", async () => {
        rest("Run");
        const end = { line: 20, character: 0 };
        h.activeEditor().viewState.applyEdits([{ range: { start: end, end }, text: "new " }], "test");
        expect(popup()).toBe("Run this test");
        await vi.advanceTimersByTimeAsync(SETTLE_MS);
        expect(popup()).toBe("Run this test");
    });

    it("a fold that moves the command away closes it", () => {
        const { viewState } = h.activeEditor();
        viewState.setFoldingRegions([{ startLine: 0, endLine: 1, isCollapsed: false }]);
        rest("Run");
        expect(popup()).toBe("Run this test");
        viewState.toggleFold(0);
        expect(popup()).toBeNull();
    });

    it("rows arriving above keep the open tooltip: the text stays under the mouse", async () => {
        h.activeEditor().viewState.scrollTop = 1;
        rest("Run");
        expect(popup()).toBe("Run this test");
        lenses = new Map([
            [0, [BARE]],
            [2, [RUN, BARE, LABEL]],
        ]);
        changed.fire();
        await vi.advanceTimersByTimeAsync(SETTLE_MS);
        expect(h.activeEditor().viewState.scrollTop).toBe(2);
        expect(popup()).toBe("Run this test");
    });

    it("another tab closes it; back in the tab the next move inside the title opens it", () => {
        const { x, y } = cellOf("Run");
        rest("Run");
        h.workbench.openFile(ws.path("b.txt"));
        expect(popup()).toBeNull();

        h.workbench.openFile(ws.path("a.ts"));
        h.testApp.render();
        simulateMouse(h.testApp, "move", x + 1, y);
        vi.advanceTimersByTime(DELAY_MS);
        expect(popup()).toBe("Run this test");
    });

    it("another tab before the delay is over: nothing opens over it", () => {
        moveTo("Run");
        h.workbench.openFile(ws.path("b.txt"));
        vi.advanceTimersByTime(DELAY_MS);
        expect(popup()).toBeNull();
    });

    it("closing the tab closes it", () => {
        rest("Run");
        const editors = h.container.get(EditorServiceDIToken);
        h.commands.execute("workbench.action.closeActiveEditor");
        h.testApp.render();
        expect(editors.getActiveEditor()).toBeNull();
        expect(popup()).toBeNull();
    });

    it("closing the tab before the delay is over: nothing opens", () => {
        moveTo("Run");
        h.commands.execute("workbench.action.closeActiveEditor");
        vi.advanceTimersByTime(DELAY_MS);
        expect(popup()).toBeNull();
    });

    it("an editor opened later has the tooltips too", async () => {
        h.workbench.openFile(ws.path("c.ts"));
        await vi.advanceTimersByTimeAsync(SETTLE_MS);
        rest("Run");
        expect(popup()).toBe("Run this test");
    });

    it("closing a tab that is not under the mouse keeps the tooltip, and it follows new lenses", async () => {
        h.workbench.openFile(ws.path("b.txt"));
        h.workbench.openFile(ws.path("a.ts"));
        rest("Run");
        expect(popup()).toBe("Run this test");

        h.commands.execute("workbench.action.closeOtherEditors");
        await vi.advanceTimersByTimeAsync(0);
        expect(h.container.get(EditorServiceDIToken).getEditors()).toHaveLength(1);
        expect(popup()).toBe("Run this test");

        await answer([{ ...RUN, tooltip: "Runs it now" }]);
        expect(popup()).toBe("Runs it now");
    });
});
