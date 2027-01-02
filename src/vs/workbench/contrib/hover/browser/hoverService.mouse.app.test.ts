import { Size } from "@tuidom/core/common/geometryPromitives";
import { StyleFlags } from "@tuidom/core/common/styleFlags";
import type { MockTerminalBackend } from "@tuidom/testing/mockTerminalBackend";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { simulateClick, simulateMouse } from "../../../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { createCursorSelection } from "../../../../editor/common/core/iSelection.ts";
import { createTextEdit } from "../../../../editor/common/core/iTextEdit.ts";
import type { HoverProvider, ICoreHover, IHoverRequest } from "../../../../editor/common/languages/iHoverSource.ts";
import type { IExtensionTextDecoration } from "../../../../editor/common/model/iExtensionTextDecoration.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import type { InMemoryConfigurationService } from "../../../../platform/configuration/common/inMemoryConfigurationService.ts";
import { ContextKeyServiceDIToken } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { ContextMenuServiceDIToken } from "../../../../platform/contextview/browser/contextMenuService.ts";
import { MarkerSeverity } from "../../../../platform/markers/common/iMarker.ts";
import { MarkerServiceDIToken } from "../../../../platform/markers/common/markerService.ts";
import { TerminalBackendDIToken } from "../../../../platform/terminal/common/terminalBackendDIToken.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import type { SyntheticTextModel } from "../../../common/editor/syntheticTextModel.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import { OutputChannelRegistryDIToken } from "../../../services/output/common/output.ts";

import { HoverComponentDIToken } from "./hoverComponent.ts";
import { HoverServiceDIToken } from "./hoverService.ts";

/** The default of `editor.hover.delay`. */
const DELAY = 300;
/** The default of `editor.hover.hidingDelay`. */
const HIDING_DELAY = 300;
/** The line the tests hover: the names are at 6..11 and 15..22. */
const LINE = "const answer = compute();";
const TARGET_LINE = 20;
const CONTROL_PRESS = "\x1b[57442;5u";

const textLines = Array.from({ length: 60 }, (_, i) => `filler${String(i)} ${"x".repeat(90)}`);
textLines[TARGET_LINE] = LINE;
textLines[TARGET_LINE + 1] = "second = other;";

// The whole workbench: the mouse over an editor → the participants → the popup on the frame.
describe("the hover under the mouse", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let configuration: InMemoryConfigurationService;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        ws = createTempWorkspace({
            prefix: "diode-mouse-hover-",
            files: { "a.txt": textLines.join("\n"), "b.txt": "elsewhere\n" },
        });
        configuration = createTestConfigurationService();
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            openFile: ws.path("a.txt"),
            focusEditor: true,
            size: new Size(100, 30),
            configurationService: configuration,
        });
        // The line in the middle of the screen: there is room for the hover on both sides.
        editor().viewState.scrollTop = TARGET_LINE - 12;
        h.testApp.render();
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
        vi.useRealTimers();
    });

    const service = () => h.container.get(HoverServiceDIToken);
    const view = () => h.container.get(HoverComponentDIToken).view;
    const editor = () => h.activeEditor();

    /** The popup's blocks on the frame, `null` when there is no popup. */
    function popup(): string | null {
        h.testApp.render();
        if (!service().isOpen()) return null;
        const { x, y } = view().globalPosition;
        const { width, height } = view().layoutSize;
        const rows = h.testApp.backend
            .screenToString()
            .split("\n")
            .slice(y + 1, y + height - 1);
        return rows
            .map((row) =>
                row
                    .slice(x + 2, x + width - 2)
                    .trim()
                    .replace(/^─+$/, "—"),
            )
            .join("|");
    }

    function cellOf(needle: string): { x: number; y: number } {
        h.testApp.render();
        const rows = h.testApp.backend.screenToString().split("\n");
        const y = rows.findIndex((row) => row.includes(needle));
        if (y < 0) throw new Error(`"${needle}" is not on the frame`);
        return { x: rows[y].indexOf(needle), y };
    }

    /** The cell of the hovered line, remembered: a popup may cover it later. */
    let line: { readonly x: number; readonly y: number };
    beforeEach(() => {
        line = cellOf(LINE);
    });

    /** The mouse over `character` of the line `LINE`, `dy` rows below it. */
    function moveTo(character: number, options: { dy?: number; ctrlKey?: boolean; button?: "left" } = {}): void {
        const { dy = 0, ...mouse } = options;
        simulateMouse(h.testApp, "move", line.x + character, line.y + dy, mouse);
    }
    async function wait(ms: number): Promise<void> {
        await vi.advanceTimersByTimeAsync(ms);
    }
    async function rest(character: number, options: Parameters<typeof moveTo>[1] = {}): Promise<void> {
        moveTo(character, options);
        await wait(DELAY);
    }

    function register(provideHover: HoverProvider["provideHover"]): void {
        h.container.get(LanguageFeaturesServiceDIToken).hoverProvider.register("*", { provideHover });
    }
    /** Names what is hovered, with the range of the word, like a language server. */
    const WORDS: readonly (readonly [number, number, string])[] = [
        [6, 12, "answer: number"],
        [15, 22, "compute()"],
    ];
    function wordHover({ line, character }: IHoverRequest): ICoreHover | undefined {
        if (line === TARGET_LINE + 1) return { contents: ["second line"], range: createRange(line, 0, line, 6) };
        const word = WORDS.find(([start, end]) => line === TARGET_LINE && start <= character && character < end);
        return word && { contents: [word[2]], range: createRange(line, word[0], line, word[1]) };
    }
    function mark(start: number, end: number, message: string): void {
        h.container
            .get(MarkerServiceDIToken)
            .changeOne("lint", editor().uri.toString(), [
                { severity: MarkerSeverity.Info, range: createRange(TARGET_LINE, start, TARGET_LINE, end), message },
            ]);
    }
    function decorate(decorations: readonly IExtensionTextDecoration[]): void {
        editor().setExtensionTextDecorations({ key: 1, decorations });
    }
    const ontoPopup = (): void => {
        const { x, y } = view().globalPosition;
        simulateMouse(h.testApp, "move", x + 1, y + 1);
    };
    const edit = (): void => {
        editor().applyExternalEdits([createTextEdit(createRange(TARGET_LINE + 2, 0, TARGET_LINE + 2, 0), "x")], "test");
    };
    /** The same document in two groups, `left` under the mouse, the focus in `right`. */
    function split(): { left: TextEditorPane; right: TextEditorPane } {
        h.commands.execute("workbench.action.splitEditor");
        h.testApp.render();
        const [left, right] = h.container.get(EditorServiceDIToken).listCodeEditors();
        for (const pane of [left, right]) pane.viewState.scrollTop = TARGET_LINE - 12;
        line = cellOf(LINE.slice(0, 14));
        return { left, right };
    }
    const set = (key: string, value: unknown) => configuration.updateValue(key, value);

    describe("opens", () => {
        it("[api:languages.registerHoverProvider] [api:HoverProvider.provideHover] after editor.hover.delay, above the character; the caret and the focus stay", async () => {
            register((request) => Promise.resolve(wordHover(request)));
            const focused = h.testApp.app.focusManager?.activeElement;

            moveTo(8);
            await wait(DELAY - 1);
            expect(popup()).toBeNull();
            await wait(1);

            expect(popup()).toBe("answer: number");
            expect(view().globalPosition.x).toBe(line.x + 8);
            expect(view().globalPosition.y + view().layoutSize.height).toBe(line.y);
            expect(editor().viewState.selections[0].active).toMatchObject({ line: 0, character: 0 });
            expect(h.testApp.app.focusManager?.activeElement).toBe(focused);
        });

        it("the delay is the setting's; 0 opens at once", async () => {
            register((request) => Promise.resolve(wordHover(request)));
            await set("editor.hover.delay", 1000);
            moveTo(8);
            await wait(999);
            expect(popup()).toBeNull();
            await wait(1);
            expect(popup()).toBe("answer: number");

            service().close();
            await set("editor.hover.delay", 0);
            moveTo(16);
            await wait(0);
            expect(popup()).toBe("compute()");
        });

        it("[api:DecorationOptions.hoverMessage] with the diagnostic, the decoration, then the provider, as Show Hover has it", async () => {
            register((request) => Promise.resolve(wordHover(request)));
            mark(0, 25, "Prefer let");
            decorate([
                {
                    range: createRange(TARGET_LINE, 6, TARGET_LINE, 12),
                    isWholeLine: false,
                    hoverMessage: ["decorated"],
                },
            ]);

            await rest(8);
            const byMouse = popup();
            expect(byMouse).toBe("Prefer let|—|decorated|—|answer: number");

            service().close();
            editor().goToPosition(TARGET_LINE, 8);
            await service().showHover();
            expect(popup()).toBe(byMouse);
        });

        it("[api:DecorationOptions.hoverMessage] over the text after the line: the hover of the line's end, at its first cell", async () => {
            const end = createRange(TARGET_LINE, LINE.length, TARGET_LINE, LINE.length);
            decorate([
                {
                    range: end,
                    isWholeLine: false,
                    hoverMessage: ["feat: answer"],
                    after: { kind: "text", text: "  Ann, 2 days ago", style: StyleFlags.None },
                },
            ]);

            await rest(LINE.length + 10);
            expect(popup()).toBe("feat: answer");
            expect(view().globalPosition.x).toBe(line.x + LINE.length);
            moveTo(LINE.length + 25);
            await wait(HIDING_DELAY);
            expect(popup()).toBeNull();
        });

        it("nothing where there is nothing to say, and nothing past the end of a line or over the gutter", async () => {
            const asked = vi.fn((request: IHoverRequest) => Promise.resolve(wordHover(request)));
            register(asked);
            await rest(2);
            expect(popup()).toBeNull();
            expect(asked).toHaveBeenCalledTimes(1);

            await rest(LINE.length);
            await rest(-3);
            expect(asked).toHaveBeenCalledTimes(1);
        });

        it("nothing while a button is held", async () => {
            register((request) => Promise.resolve(wordHover(request)));
            await rest(8, { button: "left" });
            expect(popup()).toBeNull();
        });

        it("the context key and Escape are the same as of Show Hover", async () => {
            register((request) => Promise.resolve(wordHover(request)));
            await rest(8);
            const keys = h.container.get(ContextKeyServiceDIToken);
            service().updateContextKeys(keys);
            expect(keys.get("editorHoverVisible")).toBe(true);

            h.testApp.sendKey("Escape");
            expect(popup()).toBeNull();
        });

        it("in the split that is not active, the focus is where it was", async () => {
            register((request) => Promise.resolve(wordHover(request)));
            h.commands.execute("workbench.action.splitEditor");
            h.testApp.render();
            const [left, right] = h.container.get(EditorServiceDIToken).listCodeEditors();
            expect(editor()).toBe(right);
            left.viewState.scrollTop = TARGET_LINE - 12;
            h.testApp.render();
            line = cellOf(LINE.slice(0, 14));

            await rest(8);
            expect(popup()).toBe("answer: number");
            expect(editor()).toBe(right);
        });

        it("in the output: an editor of no tab, read-only", async () => {
            register(({ uri, line }) => Promise.resolve({ contents: [`${uri.slice(0, 7)} line ${String(line)}`] }));
            h.container.get(OutputChannelRegistryDIToken).registerChannel({ id: "demo", label: "Demo" });
            const tabs = new Set(h.container.get(EditorServiceDIToken).listCodeEditors());
            h.commands.execute("workbench.action.output.toggleOutput");
            const output = h.container
                .get(EditorServiceDIToken)
                .listCodeEditors()
                .find((pane) => !tabs.has(pane));
            if (output === undefined) throw new Error("the output opened no editor");
            (output as TextEditorPane<SyntheticTextModel>).model.appendContent("\nlog entry");
            const { lineCount } = output.viewState.document;
            output.goToPosition(lineCount - 1, 0);
            line = cellOf("log entry");

            await rest(2);
            expect(popup()).toBe(`output: line ${String(lineCount - 1)}`);
        });
    });

    describe("a provider that is slow", () => {
        let answer: (hover: ICoreHover | undefined) => void;
        beforeEach(() => {
            register(
                () =>
                    new Promise((resolve) => {
                        answer = resolve;
                    }),
            );
        });

        it("is asked at half the delay; the diagnostic does not wait for it, and it comes below", async () => {
            mark(6, 12, "Prefer let");
            const asked = vi.fn(() => new Promise<undefined>(() => undefined));
            register(asked);
            moveTo(8);
            await wait(DELAY / 2 - 1);
            expect(asked).not.toHaveBeenCalled();
            await wait(1);
            expect(asked).toHaveBeenCalledTimes(1);
            await wait(DELAY / 2);
            expect(popup()).toBe("Prefer let");

            answer({ contents: ["late"] });
            await wait(0);
            expect(popup()).toBe("Prefer let|—|late");
        });

        it("is `Loading...` after three delays, until it answers", async () => {
            moveTo(8);
            await wait(3 * DELAY - 1);
            expect(popup()).toBeNull();
            await wait(1);
            expect(popup()).toBe("Loading...");

            answer({ contents: ["late"] });
            await wait(0);
            expect(popup()).toBe("late");
        });

        it("`Loading...` goes below the diagnostic, and closes when there is no answer", async () => {
            mark(6, 12, "Prefer let");
            moveTo(8);
            await wait(3 * DELAY);
            expect(popup()).toBe("Prefer let|—|Loading...");
            answer(undefined);
            await wait(0);
            expect(popup()).toBe("Prefer let");
        });

        it("nothing but `Loading...` and no answer: the popup closes", async () => {
            moveTo(8);
            await wait(3 * DELAY);
            answer(undefined);
            await wait(0);
            expect(popup()).toBeNull();
        });

        it("its answer comes while the mouse is on the popup, and after an edit", async () => {
            mark(6, 12, "Prefer let");
            editor().viewState.selections = [createCursorSelection(TARGET_LINE, 0)];
            await rest(8);
            ontoPopup();
            edit();
            answer({ contents: ["late"] });
            await wait(0);
            expect(popup()).toBe("Prefer let|—|late");
        });

        it("its answer comes when folding took the line off the screen: the popup closes", async () => {
            mark(6, 12, "Prefer let");
            await rest(8);
            expect(popup()).toBe("Prefer let");
            editor().viewState.setFoldingRegions([{ startLine: 0, endLine: TARGET_LINE - 2, isCollapsed: true }]);
            answer({ contents: ["late"] });
            await wait(0);
            expect(popup()).toBeNull();
        });

        it("more moves over the same character neither put off the hover nor ask again", async () => {
            mark(6, 12, "Prefer let");
            const asked = vi.fn(() => new Promise<undefined>(() => undefined));
            register(asked);
            moveTo(8);
            await wait(DELAY - 1);
            moveTo(8);
            await wait(1);
            expect(popup()).toBe("Prefer let");
            moveTo(8);
            await wait(DELAY);
            expect(asked).toHaveBeenCalledTimes(1);
            answer({ contents: ["late"] });
            await wait(0);
            expect(popup()).toBe("Prefer let|—|late");
        });

        it("is cancelled by a move to another character", async () => {
            const cancelled: boolean[] = [];
            register(
                (_request, token) =>
                    new Promise(() => {
                        token.onCancellationRequested(() => cancelled.push(true));
                    }),
            );
            moveTo(8);
            await wait(DELAY / 2);
            expect(cancelled).toEqual([]);
            moveTo(9);
            expect(cancelled).toEqual([true]);
        });
    });

    // Without `sticky` the hover reacts to every move at once; with it — `editor.hover.hidingDelay` below.
    describe("while it is open", () => {
        beforeEach(async () => {
            await set("editor.hover.sticky", false);
            register((request) => Promise.resolve(wordHover(request)));
        });

        it("what happens to another editor does not touch it: a scroll, its tab closed", async () => {
            const { right } = split();
            await rest(8);
            right.viewState.scrollTop += 3;
            expect(popup()).toBe("answer: number");
            h.commands.execute("workbench.action.closeActiveEditor");
            expect(h.container.get(EditorServiceDIToken).listCodeEditors()).toHaveLength(1);
            expect(popup()).toBe("answer: number");
        });

        it("an edit of another document does not put off the one about to open", async () => {
            split();
            h.workbench.openFile(ws.path("b.txt"));
            h.testApp.render();
            moveTo(8);
            editor().applyExternalEdits([createTextEdit(createRange(0, 0, 0, 0), "x")], "test");
            expect(editor().getText()).toBe("xelsewhere\n");
            await wait(DELAY);
            expect(popup()).toBe("answer: number");
        });

        it("Escape closes it and nothing else: the selection stays", async () => {
            editor().viewState.selections = [createCursorSelection(TARGET_LINE, 2), createCursorSelection(3, 1)];
            await rest(8);
            h.testApp.sendKey("Escape");
            expect(popup()).toBeNull();
            expect(editor().viewState.selections).toHaveLength(2);
            h.testApp.sendKey("Escape");
            expect(editor().viewState.selections).toHaveLength(1);
        });

        it("closed under the mouse that is on it, it does not hold back the next one", async () => {
            await set("editor.hover.sticky", true);
            await rest(8);
            ontoPopup();
            h.testApp.sendKey("Escape");
            h.testApp.render();
            simulateMouse(h.testApp, "move", 1, 0);
            await rest(8);
            expect(popup()).toBe("answer: number");
        });

        it("another character of the same word keeps it where it is", async () => {
            await rest(8);
            const at = view().globalPosition;
            moveTo(10);
            expect(popup()).toBe("answer: number");
            expect(view().globalPosition).toEqual(at);
        });

        it("another word of the line keeps the parts that are about it, the rest comes after the delay", async () => {
            mark(0, 25, "Prefer let");
            await rest(8);
            expect(popup()).toBe("Prefer let|—|answer: number");

            moveTo(16);
            expect(popup()).toBe("Prefer let");
            await wait(DELAY);
            expect(popup()).toBe("Prefer let|—|compute()");
            expect(view().globalPosition.x).toBe(line.x + 16);
        });

        it("back at the character it opened at, it is whole again and asks nothing", async () => {
            mark(0, 25, "Prefer let");
            await rest(8);
            moveTo(16);
            moveTo(8);
            expect(popup()).toBe("Prefer let|—|answer: number");
            await wait(DELAY);
            expect(popup()).toBe("Prefer let|—|answer: number");
        });

        it("back at the character it opened at, the provider is not asked again", async () => {
            const asked = vi.fn(() => Promise.resolve(undefined));
            register(asked);
            mark(0, 25, "Prefer let");
            await rest(8);
            moveTo(16);
            moveTo(8);
            await wait(DELAY);
            expect(asked).toHaveBeenCalledTimes(1);
        });

        it("a part about several lines goes with the line too", async () => {
            register(() =>
                Promise.resolve({ contents: ["block"], range: createRange(TARGET_LINE, 0, TARGET_LINE + 1, 6) }),
            );
            await rest(2);
            expect(popup()).toBe("block");
            moveTo(2, { dy: 1 });
            expect(popup()).toBeNull();
        });

        it("a whole one is not replaced by a part of the next", async () => {
            let answers: (() => void)[] = [];
            const wide = { contents: ["wide"], range: createRange(TARGET_LINE, 0, TARGET_LINE, 25) };
            register(
                () =>
                    new Promise((resolve) => {
                        answers.push(() => {
                            resolve(wide);
                        });
                    }),
            );
            mark(0, 25, "Prefer let");
            await rest(2);
            answers[0]();
            await wait(0);
            expect(popup()).toBe("Prefer let|—|wide");
            answers = [];
            await rest(3);
            expect(answers).toHaveLength(1);
            expect(popup()).toBe("Prefer let|—|wide");
        });

        it("another word with nothing in common closes it until the delay", async () => {
            await rest(8);
            moveTo(16);
            expect(popup()).toBeNull();
            await wait(DELAY);
            expect(popup()).toBe("compute()");
        });

        it("an answer without a range is for the one character", async () => {
            register(() => Promise.resolve({ contents: ["bare"] }));
            await rest(2);
            expect(popup()).toBe("bare");
            moveTo(3);
            expect(popup()).toBeNull();
        });

        it("another line closes it, and its hover comes after the delay", async () => {
            mark(0, 25, "Prefer let");
            await rest(2);
            moveTo(2, { dy: 1 });
            expect(popup()).toBeNull();
            await wait(DELAY);
            expect(popup()).toBe("second line");
        });

        it("a place without text closes it", async () => {
            await rest(8);
            moveTo(LINE.length + 2);
            expect(popup()).toBeNull();
            await rest(8);
            moveTo(-3);
            expect(popup()).toBeNull();
        });

        it("the mouse out of the editor closes it", async () => {
            await rest(8);
            expect(popup()).toBe("answer: number");
            simulateMouse(h.testApp, "move", 1, 0);
            expect(popup()).toBeNull();
        });

        it.each(["left", "right"] as const)("a %s press in the editor closes it", async (button) => {
            await rest(8);
            simulateMouse(h.testApp, "press", line.x + 8, line.y, { button });
            expect(service().isOpen()).toBe(false);
        });

        it("a press cancels the one about to open", async () => {
            moveTo(8);
            simulateClick(h.testApp, line.x + 8, line.y);
            await wait(DELAY);
            expect(popup()).toBeNull();
        });

        it("a key closes it and does its thing", async () => {
            await rest(8);
            h.testApp.sendKey("z");
            expect(popup()).toBeNull();
            expect(editor().getText().startsWith("zfiller0")).toBe(true);
        });

        it("a key with the focus elsewhere closes it too, a modifier alone does not", async () => {
            h.commands.execute("workbench.view.explorer");
            h.testApp.render();
            line = cellOf(LINE);
            await rest(8);
            expect(popup()).toBe("answer: number");

            h.testApp.backend.sendRaw(CONTROL_PRESS);
            h.testApp.backend.flushInput();
            expect(popup()).toBe("answer: number");
            h.testApp.sendKey("ArrowDown");
            expect(popup()).toBeNull();
        });

        it("the first key of a chord keeps it, the second closes it", async () => {
            await rest(8);
            h.testApp.sendKey("Ctrl+K");
            expect(popup()).toBe("answer: number");
            h.testApp.sendKey("Ctrl+C");
            expect(popup()).toBeNull();
        });

        it("Show Hover over it opens the caret's instead", async () => {
            editor().viewState.selections = [createCursorSelection(TARGET_LINE, 16)];
            await rest(8);
            h.testApp.sendKey("Ctrl+K");
            h.testApp.sendKey("Ctrl+U");
            await wait(0);
            expect(popup()).toBe("compute()");
            expect(view().globalPosition.x).toBe(line.x + 16);
        });

        it("Show Hover closes it at once, whenever the caret's comes", async () => {
            await rest(8);
            register(() => new Promise(() => undefined));
            void service().showHover();
            expect(popup()).toBeNull();
        });

        it("Show Hover again, with nothing to say any more, closes the one of the command", async () => {
            const answers = [{ contents: ["once"] }, undefined];
            register(({ character }) => Promise.resolve(character === 0 ? answers.shift() : undefined));
            editor().viewState.selections = [createCursorSelection(TARGET_LINE, 0)];
            await service().showHover();
            expect(popup()).toBe("once");
            await service().showHover();
            expect(popup()).toBeNull();
        });

        it("Show Hover at a place without a hover closes it", async () => {
            await rest(8);
            await service().showHover();
            expect(popup()).toBeNull();
        });

        it("the wheel closes it", async () => {
            await rest(8);
            simulateMouse(h.testApp, "scroll-down", line.x + 8, line.y, { button: "none" });
            expect(popup()).toBeNull();
        });

        it("a scroll to the side closes it", async () => {
            await rest(8);
            editor().viewState.scrollLeft = 1;
            expect(popup()).toBeNull();
        });

        it("a scroll cancels the one about to open", async () => {
            moveTo(8);
            editor().viewState.scrollTop += 1;
            h.testApp.render();
            await wait(DELAY);
            expect(popup()).toBeNull();
        });

        it("another tab in its place closes it; so does closing the tab", async () => {
            await rest(8);
            h.workbench.openFile(ws.path("b.txt"));
            expect(popup()).toBeNull();

            h.workbench.openFile(ws.path("a.txt"));
            await rest(8);
            expect(popup()).toBe("answer: number");
            h.commands.execute("workbench.action.closeActiveEditor");
            expect(popup()).toBeNull();
        });

        it("a resize of the terminal closes it", async () => {
            await rest(8);
            (h.container.get(TerminalBackendDIToken) as MockTerminalBackend).resize(new Size(90, 28));
            expect(popup()).toBeNull();
        });

        it("an edit keeps it, and cancels the one about to open", async () => {
            // An edit brings the caret into view: here it is there already.
            editor().viewState.selections = [createCursorSelection(TARGET_LINE, 0)];
            await rest(8);
            edit();
            expect(popup()).toBe("answer: number");
            service().close();

            moveTo(9);
            edit();
            await wait(DELAY);
            expect(popup()).toBeNull();
        });

        it("a context menu closes it and holds the next one back", async () => {
            const menus = h.container.get(ContextMenuServiceDIToken);
            await rest(8);
            menus.showContextMenu({
                getOwner: () => h.workbench.view,
                getAnchor: () => ({ screenX: 60, screenY: 2 }),
                getEntries: () => [{ label: "Entry", onSelect: () => undefined }],
            });
            expect(menus.isContextMenuVisible()).toBe(true);
            expect(popup()).toBeNull();
            await rest(8);
            expect(popup()).toBeNull();
        });
    });

    describe("editor.hover.sticky", () => {
        beforeEach(() => {
            register((request) => Promise.resolve(wordHover(request)));
        });

        it("on: the mouse on the popup keeps it, off it and off the editor closes it", async () => {
            await rest(8);
            ontoPopup();
            await wait(DELAY);
            expect(popup()).toBe("answer: number");
            simulateMouse(h.testApp, "move", 1, 0);
            expect(popup()).toBeNull();
        });

        it("on: from the popup back to the text the text decides", async () => {
            await rest(8);
            ontoPopup();
            moveTo(9);
            expect(popup()).toBe("answer: number");
            ontoPopup();
            moveTo(2, { dy: 1 });
            await wait(HIDING_DELAY);
            expect(popup()).toBeNull();
        });

        it("on: what was passed on the way to the popup does not replace it", async () => {
            mark(0, 25, "Prefer let");
            await rest(8);
            moveTo(16);
            ontoPopup();
            await wait(3 * DELAY);
            expect(popup()).toBe("Prefer let|—|answer: number");
        });

        it("off: going onto the popup closes it", async () => {
            await set("editor.hover.sticky", false);
            await rest(8);
            ontoPopup();
            expect(popup()).toBeNull();
        });

        it("on: the mouse leaves the hover of the command alone", async () => {
            editor().viewState.selections = [createCursorSelection(TARGET_LINE, 16)];
            await service().showHover();
            expect(popup()).toBe("compute()");

            await rest(8);
            await rest(LINE.length + 3);
            ontoPopup();
            simulateMouse(h.testApp, "move", 1, 0);
            expect(popup()).toBe("compute()");
            h.testApp.sendKey("ArrowRight");
            expect(popup()).toBeNull();
        });

        it("on: out of the editor the mouse leaves it alone too, and a key that moves no caret does", async () => {
            editor().viewState.selections = [createCursorSelection(TARGET_LINE, 16)];
            moveTo(2);
            await service().showHover();
            simulateMouse(h.testApp, "move", 1, 0);
            expect(popup()).toBe("compute()");
            h.testApp.sendKey("F6");
            expect(popup()).toBe("compute()");
        });

        it("on: the command that found nothing does not hold back the mouse", async () => {
            await service().showHover();
            expect(popup()).toBeNull();
            await rest(8);
            expect(popup()).toBe("answer: number");
        });

        it("off: the mouse that leaves another editor leaves the hover of the command", async () => {
            await set("editor.hover.sticky", false);
            const { right } = split();
            right.viewState.selections = [createCursorSelection(TARGET_LINE, 8)];
            moveTo(2);
            await service().showHover();
            simulateMouse(h.testApp, "move", 1, 0);
            expect(popup()).toBe("answer: number");
        });

        it("off: over another editor it closes the hover of the command, even at the same position", async () => {
            await set("editor.hover.sticky", false);
            const { right } = split();
            right.viewState.selections = [createCursorSelection(TARGET_LINE, 8)];
            await service().showHover();
            expect(popup()).toBe("answer: number");
            expect(view().globalPosition.x).toBeGreaterThan(line.x + 20);

            moveTo(8);
            expect(popup()).toBeNull();
            await wait(DELAY);
            expect(popup()).toBe("answer: number");
            expect(view().globalPosition.x).toBe(line.x + 8);
        });

        it("off: the hover of the command is as any other to the mouse", async () => {
            await set("editor.hover.sticky", false);
            editor().viewState.selections = [createCursorSelection(TARGET_LINE, 16)];
            await service().showHover();
            moveTo(8);
            expect(popup()).toBeNull();
            await wait(DELAY);
            expect(popup()).toBe("answer: number");
        });
    });

    describe("editor.hover.hidingDelay", () => {
        /** Past the end of the line, and past the right edge of the popup: farther from it than the anchor. */
        const AWAY = LINE.length + 20;
        beforeEach(() => {
            register((request) => Promise.resolve(wordHover(request)));
        });

        it("the mouse that went away closes it after the delay, by where it is then", async () => {
            await rest(8);
            moveTo(AWAY);
            await wait(HIDING_DELAY - 1);
            expect(popup()).toBe("answer: number");
            await wait(1);
            expect(popup()).toBeNull();
        });

        it("the delay is the setting's, and more moves do not put it off", async () => {
            await set("editor.hover.hidingDelay", 1000);
            await rest(8);
            moveTo(AWAY);
            await wait(600);
            moveTo(AWAY + 1);
            await wait(399);
            expect(popup()).toBe("answer: number");
            await wait(1);
            expect(popup()).toBeNull();
        });

        it("back at the anchor in time, it is as it was; the next leave has the whole delay", async () => {
            await rest(8);
            moveTo(AWAY);
            await wait(HIDING_DELAY - 1);
            moveTo(8);
            await wait(3 * HIDING_DELAY);
            expect(popup()).toBe("answer: number");

            moveTo(AWAY);
            await wait(HIDING_DELAY - 1);
            expect(popup()).toBe("answer: number");
            await wait(1);
            expect(popup()).toBeNull();
        });

        it("on the popup in time, it stays; back off it the delay starts anew", async () => {
            await rest(8);
            moveTo(AWAY);
            await wait(HIDING_DELAY - 1);
            ontoPopup();
            await wait(3 * HIDING_DELAY);
            expect(popup()).toBe("answer: number");

            moveTo(AWAY);
            await wait(HIDING_DELAY - 1);
            ontoPopup();
            moveTo(AWAY);
            await wait(HIDING_DELAY - 1);
            expect(popup()).toBe("answer: number");
            await wait(1);
            expect(popup()).toBeNull();
        });

        it("another line: its hover comes after both delays", async () => {
            await rest(8);
            moveTo(2, { dy: 1 });
            await wait(HIDING_DELAY - 1);
            expect(popup()).toBe("answer: number");
            await wait(1);
            expect(popup()).toBeNull();
            await wait(DELAY);
            expect(popup()).toBe("second line");
        });

        it("0: at once", async () => {
            await set("editor.hover.hidingDelay", 0);
            await rest(8);
            moveTo(AWAY);
            expect(popup()).toBeNull();
        });

        it("the mouse out of the editor, a press, a key and a scroll do not wait for it", async () => {
            const closers = [
                () => {
                    simulateMouse(h.testApp, "move", 1, 0);
                },
                () => {
                    simulateMouse(h.testApp, "press", line.x + AWAY, line.y, { button: "left" });
                },
                () => {
                    h.testApp.sendKey("F6");
                },
                () => (editor().viewState.scrollLeft = 1),
            ];
            for (const close of closers) {
                await rest(8);
                expect(popup()).toBe("answer: number");
                moveTo(AWAY);
                close();
                expect(popup()).toBeNull();
            }
        });

        it("closed by a key meanwhile, it does not come back by itself", async () => {
            await rest(8);
            moveTo(9);
            h.testApp.sendKey("F6");
            await wait(HIDING_DELAY + DELAY);
            expect(popup()).toBeNull();
        });

        it("an edit meanwhile keeps it until the next move", async () => {
            editor().viewState.selections = [createCursorSelection(TARGET_LINE, 0)];
            await rest(8);
            moveTo(AWAY);
            edit();
            await wait(HIDING_DELAY);
            expect(popup()).toBe("answer: number");
            moveTo(AWAY);
            await wait(HIDING_DELAY);
            expect(popup()).toBeNull();
        });

        it("a late answer meanwhile does not make the mouse that went away closer", async () => {
            let answer: (hover: ICoreHover) => void = () => undefined;
            register(
                () =>
                    new Promise((resolve) => {
                        answer = resolve;
                    }),
            );
            await rest(8);
            moveTo(AWAY);
            answer({ contents: ["late"] });
            await wait(HIDING_DELAY - 1);
            expect(popup()).toContain("late");
            await wait(1);
            expect(popup()).toBeNull();
        });
    });

    // The popup opens right above the line, from the anchor to the right: along the line under it is no farther.
    describe("the mouse on its way to the popup", () => {
        beforeEach(async () => {
            register((request) => Promise.resolve(wordHover(request)));
            await set("editor.hover.hidingDelay", 0);
        });

        it("keeps it as it is, until the new place has something to say", async () => {
            mark(0, 12, "Prefer let");
            await rest(8);
            moveTo(16);
            await wait(DELAY - 1);
            expect(popup()).toBe("Prefer let|—|answer: number");
            await wait(1);
            expect(popup()).toBe("compute()");
            expect(view().globalPosition.x).toBe(line.x + 16);
        });

        it("keeps it over a character without a hover and past the end of the line", async () => {
            await rest(8);
            moveTo(13);
            await wait(3 * DELAY);
            expect(popup()).toBe("answer: number");
            moveTo(LINE.length);
            await wait(3 * DELAY);
            expect(popup()).toBe("answer: number");
        });

        it("past the end of the line it drops what the mouse passed before", async () => {
            await rest(8);
            moveTo(16);
            moveTo(LINE.length);
            await wait(DELAY);
            expect(popup()).toBe("answer: number");
        });

        it("does not show `Loading...` or a part of the next one over it", async () => {
            mark(0, 25, "Prefer let");
            register(({ character }) => (character === 8 ? Promise.resolve(undefined) : new Promise(() => undefined)));
            await rest(8);
            moveTo(16);
            await wait(3 * DELAY);
            expect(popup()).toBe("Prefer let|—|answer: number");
        });

        it("is measured from the closest place since the show", async () => {
            // Opened from the far end of the text after the line: the popup is at its first cell.
            const end = createRange(TARGET_LINE, LINE.length, TARGET_LINE, LINE.length);
            decorate([
                {
                    range: end,
                    isWholeLine: false,
                    hoverMessage: ["blame"],
                    after: { kind: "text", text: "-".repeat(40), style: StyleFlags.None },
                },
            ]);
            await rest(LINE.length + 30);
            expect(popup()).toBe("blame");

            moveTo(LINE.length + 26, { dy: 1 });
            moveTo(LINE.length + 22, { dy: 1 });
            expect(popup()).toBe("blame");
            moveTo(LINE.length + 24, { dy: 1 });
            expect(popup()).toBeNull();
        });

        it("counts the moves of the grace too", async () => {
            await set("editor.hover.hidingDelay", HIDING_DELAY);
            await rest(8);
            moveTo(7, { dy: 1 });
            moveTo(13);
            await wait(HIDING_DELAY + DELAY);
            expect(popup()).toBe("answer: number");
            moveTo(3);
            await wait(HIDING_DELAY);
            expect(popup()).toBeNull();
        });

        it("the closest place of the grace counts, not only the one it ends at", async () => {
            await set("editor.hover.hidingDelay", HIDING_DELAY);
            const end = createRange(TARGET_LINE, LINE.length, TARGET_LINE, LINE.length);
            decorate([
                {
                    range: end,
                    isWholeLine: false,
                    hoverMessage: ["blame"],
                    after: { kind: "text", text: "-".repeat(40), style: StyleFlags.None },
                },
            ]);
            await rest(LINE.length + 30);
            expect(popup()).toBe("blame");

            moveTo(LINE.length + 22, { dy: 1 });
            moveTo(LINE.length + 26, { dy: 1 });
            await wait(HIDING_DELAY);
            expect(popup()).toBeNull();
        });

        it("on the popup, what the mouse passed before does not replace it", async () => {
            await rest(8);
            expect(popup()).toBe("answer: number");
            moveTo(16);
            ontoPopup();
            await wait(3 * DELAY);
            expect(popup()).toBe("answer: number");
        });

        it("keeps it over a character whose hover is empty", async () => {
            register(({ character }) => Promise.resolve(character === 13 ? { contents: [] } : undefined));
            await rest(8);
            expect(popup()).toBe("answer: number");
            await rest(13);
            expect(popup()).toBe("answer: number");
        });

        it("without sticky does not matter", async () => {
            await set("editor.hover.sticky", false);
            await rest(8);
            moveTo(13);
            expect(popup()).toBeNull();
        });
    });

    describe("the mouse on its way to the popup that is still `Loading...`", () => {
        /** The name answers late, the other characters have nothing to say. */
        let answer: () => void;
        beforeEach(async () => {
            register(({ character }) =>
                character === 8
                    ? new Promise((resolve) => {
                          answer = () => {
                              resolve({ contents: ["late"] });
                          };
                      })
                    : Promise.resolve(undefined),
            );
            await rest(8);
            await wait(2 * DELAY);
            expect(popup()).toBe("Loading...");
        });

        it("a stop over a character without a hover does not leave `Loading...` for good", async () => {
            moveTo(13);
            await wait(HIDING_DELAY + 3 * DELAY);
            answer();
            await wait(3 * DELAY);
            expect(popup()).toBe("late");
        });

        it("the place the mouse stopped at is asked with the next move, once the late answer came", async () => {
            register((request) => Promise.resolve(wordHover(request)));
            await set("editor.hover.hidingDelay", 0);
            moveTo(16);
            await wait(3 * DELAY);
            expect(popup()).toContain("Loading...");
            answer();
            await wait(0);
            expect(popup()).toContain("late");
            moveTo(17);
            await wait(DELAY);
            expect(popup()).toBe("compute()");
        });

        it("once the line took it over, the next place is asked at once", async () => {
            mark(0, 25, "Prefer let, it is shorter");
            let answerNext: () => void = () => undefined;
            register((request) =>
                request.character === 16
                    ? new Promise((resolve) => {
                          answerNext = () => {
                              resolve(wordHover(request));
                          };
                      })
                    : Promise.resolve(undefined),
            );
            await set("editor.hover.hidingDelay", 0);
            service().close();
            await rest(8);
            await wait(2 * DELAY);
            expect(popup()).toBe("Prefer let, it is shorter|—|Loading...");

            // Away, along the diagnostic; then closer, past the end of the line.
            moveTo(6);
            expect(popup()).toBe("Prefer let, it is shorter");
            moveTo(LINE.length);
            expect(popup()).toBe("Prefer let, it is shorter");
            moveTo(16);
            await wait(3 * DELAY);
            expect(popup()).toBe("Prefer let, it is shorter");
            answerNext();
            await wait(0);
            expect(popup()).toBe("Prefer let, it is shorter|—|compute()");
        });

        it("a stop over a character without a hover, then the popup: no `Loading...` for good", async () => {
            moveTo(13);
            await wait(HIDING_DELAY + 1);
            ontoPopup();
            answer();
            await wait(3 * DELAY);
            expect(popup()).toBe("late");
        });
    });

    describe("editor.hover.enabled", () => {
        beforeEach(() => {
            register((request) => Promise.resolve(wordHover(request)));
        });

        it("off closes an open one at once; the mouse opens none, the command does", async () => {
            await rest(8);
            await set("editor.hover.delay", DELAY);
            expect(popup()).toBe("answer: number");
            await set("editor.hover.enabled", "off");
            expect(popup()).toBeNull();
            await rest(8);
            expect(popup()).toBeNull();

            editor().viewState.selections = [createCursorSelection(TARGET_LINE, 16)];
            await service().showHover();
            expect(popup()).toBe("compute()");
        });

        it("off is off with Ctrl too, and leaves the open hover of the command", async () => {
            editor().viewState.selections = [createCursorSelection(TARGET_LINE, 16)];
            await service().showHover();
            await set("editor.hover.enabled", "off");
            expect(popup()).toBe("compute()");
            service().close();
            await rest(8, { ctrlKey: true });
            expect(popup()).toBeNull();
        });

        it("a boolean of old settings is on or off", async () => {
            await set("editor.hover.enabled", false);
            await rest(8);
            expect(popup()).toBeNull();
            await set("editor.hover.enabled", true);
            await rest(9);
            expect(popup()).toBe("answer: number");
        });

        it("onKeyboardModifier: only a move with Ctrl, one without it closes", async () => {
            await set("editor.hover.enabled", "onKeyboardModifier");
            await rest(8);
            expect(popup()).toBeNull();
            await rest(8, { ctrlKey: true });
            expect(popup()).toBe("answer: number");
            moveTo(9);
            expect(popup()).toBe("answer: number");
            await wait(HIDING_DELAY);
            expect(popup()).toBeNull();
        });

        const pressControl = async (): Promise<void> => {
            h.testApp.backend.sendRaw(CONTROL_PRESS);
            h.testApp.backend.flushInput();
            await wait(DELAY);
        };

        it("onKeyboardModifier: Ctrl alone after a scroll of this editor shows nothing, of another it does", async () => {
            await set("editor.hover.enabled", "onKeyboardModifier");
            moveTo(8);
            editor().viewState.scrollLeft = 1;
            await pressControl();
            expect(popup()).toBeNull();

            editor().viewState.scrollLeft = 0;
            const { right } = split();
            moveTo(8);
            right.viewState.scrollTop += 1;
            await pressControl();
            expect(popup()).toBe("answer: number");
        });

        it("onKeyboardModifier: Ctrl alone after an edit shows nothing until the mouse moves", async () => {
            await set("editor.hover.enabled", "onKeyboardModifier");
            // An edit scrolls to the caret.
            editor().viewState.selections = [createCursorSelection(TARGET_LINE, 0)];
            moveTo(8);
            edit();
            await pressControl();
            expect(popup()).toBeNull();
            moveTo(8);
            await pressControl();
            expect(popup()).toBe("answer: number");
        });

        it("onKeyboardModifier: Ctrl pressed alone over the text the mouse rests on", async () => {
            await rest(8);
            service().close();
            await pressControl();
            expect(popup()).toBeNull();

            await set("editor.hover.enabled", "onKeyboardModifier");
            await pressControl();
            expect(popup()).toBe("answer: number");

            service().close();
            simulateMouse(h.testApp, "move", 1, 0);
            await pressControl();
            expect(popup()).toBeNull();
        });
    });

    describe("its place", () => {
        beforeEach(() => {
            register(() => Promise.resolve({ contents: ["one", "two"] }));
        });
        const place = (): { top: number; bottom: number } => {
            const { y } = view().globalPosition;
            return { top: y, bottom: y + view().layoutSize.height };
        };
        const scrollTargetTo = (row: number): void => {
            editor().viewState.scrollTop = TARGET_LINE - row;
            line = cellOf(LINE);
        };

        it("editor.hover.above off: below the line, above it at the bottom of the screen", async () => {
            await set("editor.hover.above", false);
            await rest(8);
            popup();
            expect(place().top).toBe(line.y + 1);

            service().close();
            scrollTargetTo(editor().viewState.viewportHeight - 1);
            await rest(8);
            popup();
            expect(place().bottom).toBe(line.y);
        });

        it("editor.hover.above on: below the line at the top of the screen", async () => {
            scrollTargetTo(0);
            await rest(8);
            popup();
            expect(place().top).toBe(line.y + 1);
        });

        it("at the right edge of the screen it moves left and still shows all of itself", async () => {
            const wide = "w".repeat(60);
            register(({ line }) => Promise.resolve(line === TARGET_LINE - 1 ? { contents: [wide] } : undefined));
            await rest(50, { dy: -1 });
            expect(popup()).toContain(wide);
            expect(view().globalPosition.x + view().layoutSize.width).toBe(100);
        });

        it("on a low screen it is cut to the larger side and leaves the line in sight", async () => {
            h.testApp.backend.resize(new Size(100, 14));
            register(() =>
                Promise.resolve({ contents: [Array.from({ length: 20 }, (_, i) => `n${String(i)}`).join("\n\n")] }),
            );
            scrollTargetTo(3);
            await rest(8);
            h.testApp.render();
            expect(h.testApp.backend.screenToString()).toContain(LINE);
            expect(service().isOpen()).toBe(true);
        });
    });
});
