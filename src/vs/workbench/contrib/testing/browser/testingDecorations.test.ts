import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import type { MenuEntry, MenuItemEntry, MenuSubmenuEntry } from "@tuidom/elements/menu/popupMenuElement";
import { describe, expect, it, vi } from "vitest";

import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import {
    add,
    setupExplorer,
    SwitchableIcons,
    testProfile,
    THEME,
    update,
    wireItem,
} from "../../../../../TestUtils/testingExplorerHarness.ts";
import { testId } from "../../../../../TestUtils/testTree.ts";
import { CODICON_GLYPHS } from "../../../../base/common/codicons.generated.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { EditorElement } from "../../../../editor/browser/editorElement.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { createCursorSelection, createSelection } from "../../../../editor/common/core/iSelection.ts";
import { createTextEdit } from "../../../../editor/common/core/iTextEdit.ts";
import { TextDocument } from "../../../../editor/common/model/textDocument.ts";
import { EditorViewState } from "../../../../editor/common/viewModel/editorViewState.ts";
import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";
import { SPINNER_FRAMES } from "../../../../platform/progress/common/progressService.ts";
import {
    type IProductIconService,
    StaticProductIconService,
} from "../../../../platform/theme/common/productIconService.ts";
import {
    type IWireTestItem,
    TestItemExpandState,
    TestResultState,
    TestRunProfileBitset,
} from "../../../api/common/testingWireTypes.ts";
import type { QuickInputService } from "../../../browser/parts/quickinput/quickInputService.ts";
import type { QuickPickItem } from "../../../common/quickPickItem.ts";
import { registerExtensionMenus } from "../../../services/extensions/common/extensionMenuContributor.ts";
import type { NotificationService } from "../../../services/notification/browser/notificationService.ts";
import { EditorLineNumberContextMenu } from "../../codeEditor/browser/editorLineNumberMenu.ts";

import {
    type ITestingDecorationsEditor,
    MAX_TESTS_IN_SUBMENU,
    PEEK_TEST_ERROR_COMMAND,
    TestingDecorations,
} from "./testingDecorations.ts";

const { NotExpandable, Expandable, Expanded } = TestItemExpandState;
const { Running, Passed, Failed } = TestResultState;

const URI = "file:///w/src/math.test.ts";
const OTHER_URI = "file:///w/src/other.test.ts";
const ROOT = ["vitest"];
const FILE = ["vitest", "math.test.ts"];
const SUITE = [...FILE, "math"];
const ADDS = [...SUITE, "adds"];
const FAILS = [...SUITE, "fails"];

const TEXT = [
    'import { it } from "vitest";',
    'describe("math", () => {',
    '    it("adds", () => {});',
    "",
    '    it("fails", () => {});',
    "});",
].join("\n");

const NERD = new StaticProductIconService(true);
const RUN = CODICON_GLYPHS.run;
const RUN_ALL = CODICON_GLYPHS["run-all"];
const PASS = CODICON_GLYPHS.pass;
const ERROR = CODICON_GLYPHS.error;

function item(path: readonly string[], line?: number, uri = URI): IWireTestItem {
    return wireItem(path, path[path.length - 1], {
        uri: line === undefined ? undefined : uri,
        range: line === undefined ? null : createRange(line, 4, line, 20),
    });
}

interface IOpenEditor {
    readonly editor: ITestingDecorationsEditor & { isTooLargeForTokenization: boolean };
    readonly element: EditorElement;
    readonly app: TestApp;
    readonly largeFileLeft: Emitter<void>;
    /** How many times the glyphs were set. */
    sets(): number;
    /** The gutter cells left of the text of a 0-based line. */
    gutter(line: number): string;
    fg(x: number, line: number): number;
    click(x: number, line: number, button?: "left" | "right", altKey?: boolean): void;
}

interface ISetupOptions {
    readonly settings?: Record<string, unknown>;
    /** The index the quick pick answers with. */
    readonly picks?: (items: readonly QuickPickItem[]) => number;
    readonly icons?: IProductIconService;
    /** Before the progress shows, a running test has the spinner's first frame. */
    readonly progressDelayMs?: number;
}

function setup(options: ISetupOptions = {}) {
    const picked: string[][] = [];
    const placeholders: string[] = [];
    const quickInput = {
        quickPick: (opts: { placeholder: string; items: readonly QuickPickItem[] }) => {
            picked.push(opts.items.map((entry) => entry.label));
            placeholders.push(opts.placeholder);
            return Promise.resolve(opts.items[options.picks?.(opts.items) ?? 0]);
        },
    } as unknown as QuickInputService;
    const explorer = setupExplorer({
        quickInput,
        progress: { delayMs: options.progressDelayMs ?? 0, intervalMs: 5, minVisibleMs: 0 },
    });
    explorer.registerController("vitest", "Vitest");
    explorer.profiles.addProfile({
        controllerId: "vitest",
        profileId: 1,
        label: "Run",
        group: TestRunProfileBitset.Run,
        isDefault: true,
        tag: null,
        hasConfigurationHandler: false,
        supportsContinuousRun: false,
    });
    const settings: Record<string, unknown> = {
        "testing.gutterEnabled": true,
        "testing.defaultGutterClickAction": "run",
        ...options.settings,
    };
    const configurationChanged = new Emitter<{ affectsConfiguration(key: string): boolean }>();
    const configuration = {
        get: (key: string) => settings[key],
        onDidChangeConfiguration: configurationChanged.event,
    } as unknown as IConfigurationService;
    const setSetting = (key: string, value: unknown): void => {
        settings[key] = value;
        configurationChanged.fire({ affectsConfiguration: (affected) => affected === key });
    };
    const editorsChanged = new Emitter<void>();
    const open: ITestingDecorationsEditor[] = [];
    const toasts: string[] = [];
    const ui = {
        saveAllBeforeTest: () => Promise.resolve(),
        showError: (message: string) => toasts.push(message),
    };
    const editorSource = { getEditors: () => open, onDidChangeEditors: editorsChanged.event };
    const lineMenu = new EditorLineNumberContextMenu(
        editorSource,
        explorer.views.menuService,
        explorer.views.contextMenu,
        explorer.views.commands,
        { show: (message: { message: string }) => toasts.push(message.message) } as unknown as NotificationService,
    );
    const start = (): TestingDecorations =>
        new TestingDecorations(
            editorSource,
            explorer.tests,
            explorer.results,
            explorer.profiles,
            configuration,
            explorer.progress,
            options.icons ?? NERD,
            explorer.views.menuService,
            lineMenu,
            explorer.views.commands,
            quickInput,
            ui,
        );
    const decorations = start();

    const openEditor = (uri = URI, text = TEXT): IOpenEditor => {
        const element = new EditorElement(new EditorViewState(new TextDocument(text)));
        element.occurrenceHighlightEnabled = false;
        element.setStyleVars(THEME.colors as Record<string, number>);
        const app = TestApp.createWithContent(element, new Size(40, 8));
        const largeFileLeft = new Emitter<void>();
        let sets = 0;
        const editor = {
            uri: Uri.parse(uri),
            languageId: "typescript",
            view: element,
            isTooLargeForTokenization: false,
            onDidChangeTooLargeForTokenization: largeFileLeft.event,
            setGlyphMarginDecorations: (owner, glyphs) => {
                sets++;
                element.setGlyphMarginDecorations(owner, glyphs);
            },
            onDidClickGlyphMargin: (listener) => element.onDidClickGlyphMargin(listener),
            getGlyphMarginDecorations: (owner) => element.getGlyphMarginDecorations(owner),
            viewState: element.viewState,
            onDidContextMenuGutter: (listener) => element.onDidContextMenuGutter(listener),
        } satisfies ITestingDecorationsEditor & { isTooLargeForTokenization: boolean };
        return {
            editor,
            element,
            app,
            largeFileLeft,
            sets: () => sets,
            gutter: (line) => {
                app.render();
                return app.backend.getTextAt(new Point(0, line), element.gutterWidth);
            },
            fg: (x, line) => {
                app.render();
                return app.backend.getFgAt(new Point(x, line));
            },
            click: (x, line, button = "left", altKey = false) => {
                app.render();
                for (const action of ["press", "release"] as const) {
                    app.backend.simulateMouse({
                        kind: "mouse",
                        button,
                        x: x + 1,
                        y: line + 1,
                        action,
                        shiftKey: false,
                        altKey,
                        ctrlKey: false,
                        raw: "",
                    });
                }
            },
        };
    };
    const show = (editor: IOpenEditor): IOpenEditor => {
        open.push(editor.editor);
        editorsChanged.fire();
        return editor;
    };
    const close = (editor: IOpenEditor): void => {
        open.splice(open.indexOf(editor.editor), 1);
        editorsChanged.fire();
    };
    /** `math.test.ts` → `math` (line 1) → `adds` (line 2), `fails` (line 4). */
    const publishTests = (): void => {
        explorer.tests.publishDiff([
            add(wireItem(ROOT, "Vitest"), Expanded),
            add(item(FILE), Expanded),
            add(item(SUITE, 1), Expanded),
            add(item(ADDS, 2), NotExpandable),
            add(item(FAILS, 4), NotExpandable),
        ]);
    };
    /** The run the core asked for last, reported as the extension would. */
    const report = () => {
        const request = explorer.runs.at(-1)!;
        const result = explorer.results.getResult(request.requests[0].runId)!;
        result.addTask({ id: "t", name: "vitest", ctrlId: "vitest" });
        return {
            request,
            result,
            state: (path: readonly string[], value: TestResultState): void => {
                result.addTestChainToRun(
                    "vitest",
                    path.map((_, i) => wireItem(path.slice(0, i + 1))),
                );
                result.updateState(testId(...path), "t", value);
            },
            end: (): void => {
                result.markTaskComplete("t");
                request.finish();
            },
        };
    };
    /** A Debug profile (id 2) next to the Run one (id 1). */
    const addDebugProfile = (): void => {
        explorer.profiles.addProfile(testProfile(TestRunProfileBitset.Debug, { profileId: 2 }));
    };
    const menu = (): MenuEntry[] => explorer.views.shown.at(-1)?.getEntries?.() ?? [];
    const labels = (entries: readonly MenuEntry[] = menu()): string[] =>
        entries.map((entry) => (entry.type === "separator" ? "-" : entry.label));
    const select = (label: string, entries: readonly MenuEntry[] = menu()): void => {
        const entry = entries.find((candidate) => candidate.type !== "separator" && candidate.label === label);
        expect(entry, `"${label}" in ${labels(entries).join(", ")}`).toBeDefined();
        (entry as MenuItemEntry).onSelect?.();
    };
    return {
        explorer,
        decorations,
        start,
        openEditor,
        show,
        close,
        publishTests,
        addDebugProfile,
        report,
        menu,
        labels,
        select,
        setSetting,
        picked,
        placeholders,
        toasts,
    };
}

type Setup = ReturnType<typeof setup>;

async function flush(): Promise<void> {
    await Promise.resolve();
}

/** Runs through a click on `fails`, reports `adds` passed and `fails` failed. */
async function runAndFail(s: Setup, open: IOpenEditor): Promise<void> {
    await flush();
    open.click(1, 1);
    await vi.waitFor(() => {
        expect(s.explorer.runs).toHaveLength(1);
    });
    const run = s.report();
    run.state(ADDS, Passed);
    run.state(FAILS, Failed);
    run.end();
    await vi.waitFor(() => {
        expect(run.result.completedAt).toBeDefined();
    });
    await flush();
}

describe("TestingDecorations", () => {
    it("before a run: run-all on a suite's line, run on each test's, in the run action's color; other lines plain", async () => {
        const s = setup();
        const open = s.show(s.openEditor());
        s.publishTests();
        await flush();

        expect(open.gutter(0)).toBe("   1   ");
        expect(open.gutter(1)).toBe(` ${RUN_ALL} 2   `);
        expect(open.gutter(2)).toBe(` ${RUN} 3   `);
        expect(open.gutter(3)).toBe("   4   ");
        expect(open.gutter(4)).toBe(` ${RUN} 5   `);
        expect(open.fg(1, 2)).toBe(THEME.getColor("testing.runAction"));
    });

    it("an editor of a file without tests keeps the gutter it had", async () => {
        const s = setup();
        s.publishTests();
        const other = s.show(s.openEditor(OTHER_URI));
        await flush();
        expect(other.element.gutterWidth).toBe(6);
        expect(other.gutter(1)).toBe("  2   ");
    });

    it("a left click on a test's glyph runs only that test and leaves the cursor; the glyph then shows its state", async () => {
        const s = setup();
        const open = s.show(s.openEditor());
        s.publishTests();
        await flush();
        open.element.viewState.selections = [createCursorSelection(5, 1)];

        open.click(1, 4);

        await vi.waitFor(() => {
            expect(s.explorer.runs).toHaveLength(1);
        });
        expect(s.explorer.runs[0].requests.map((request) => request.testIds)).toEqual([[testId(...FAILS)]]);
        expect(open.element.viewState.selections).toEqual([createCursorSelection(5, 1)]);

        const run = s.report();
        run.state(FAILS, Failed);
        run.end();
        await vi.waitFor(() => {
            expect(open.gutter(4)).toBe(` ${ERROR} 5   `);
        });
        expect(open.fg(1, 4)).toBe(THEME.getColor("testing.iconFailed"));
        // The suite's glyph takes its children's state from the run.
        expect(open.gutter(1)).toBe(` ${ERROR} 2   `);
        expect(open.gutter(2)).toBe(` ${RUN} 3   `);
        expect(open.element.getScrollBarMarkers()).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ start: 1, color: THEME.getColor("editorOverviewRuler.errorForeground") }),
                expect.objectContaining({ start: 4, color: THEME.getColor("editorOverviewRuler.errorForeground") }),
            ]),
        );
    });

    it("a suite's glyph runs the suite alone, not its tests again", async () => {
        const s = setup();
        const open = s.show(s.openEditor());
        s.publishTests();
        await runAndFail(s, open);

        expect(s.explorer.runs[0].requests.map((request) => request.testIds)).toEqual([[testId(...SUITE)]]);
        expect(open.gutter(2)).toBe(` ${PASS} 3   `);
        expect(open.fg(1, 2)).toBe(THEME.getColor("testing.iconPassed"));
    });

    it("[api:TestController.invalidateTestResults] an outdated test dims its line's glyph, also one of several on the line; other lines stay", async () => {
        const s = setup();
        const open = s.show(s.openEditor());
        s.publishTests();
        await runAndFail(s, open);
        // Tests without a result: a second one on the line of `adds` and one on a line of its own.
        s.explorer.tests.publishDiff([
            add(item([...SUITE, "twin"], 2), NotExpandable),
            add(item([...SUITE, "alone"], 3), NotExpandable),
        ]);
        await vi.waitFor(() => {
            expect(open.gutter(3)).toBe(` ${RUN} 4   `);
        });
        expect(open.fg(1, 2)).toBe(THEME.getColor("testing.iconPassed"));

        s.explorer.adapter.markTestRetired([testId(...ADDS)]);
        await vi.waitFor(() => {
            expect(open.fg(1, 2)).toBe(THEME.getColor("testing.iconPassed.retired"));
        });
        expect(open.gutter(2)).toBe(` ${PASS} 3   `);
        expect(open.fg(1, 1)).toBe(THEME.getColor("testing.iconFailed"));
        expect(open.fg(1, 4)).toBe(THEME.getColor("testing.iconFailed"));
    });

    it("a running test spins with the progress clock", async () => {
        const s = setup();
        const open = s.show(s.openEditor());
        s.publishTests();
        await flush();
        open.click(1, 2);
        await vi.waitFor(() => {
            expect(s.explorer.runs).toHaveLength(1);
        });
        const run = s.report();
        run.state(ADDS, Running);
        await flush();

        const frames = new Set<string>();
        await vi.waitFor(() => {
            frames.add(open.gutter(2).charAt(1));
            expect(frames.size).toBeGreaterThan(1);
        });
        expect([...frames].every((frame) => "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏".includes(frame))).toBe(true);
        run.state(ADDS, Passed);
        run.end();
        await vi.waitFor(() => {
            expect(open.gutter(2)).toBe(` ${PASS} 3   `);
        });
    });

    it("before the progress shows, a running test has the spinner's first frame", async () => {
        const s = setup({ progressDelayMs: 60_000 });
        const open = s.show(s.openEditor());
        s.publishTests();
        await flush();
        open.click(1, 2);
        await vi.waitFor(() => {
            expect(s.explorer.runs).toHaveLength(1);
        });
        s.report().state(ADDS, Running);
        await flush();
        expect(open.gutter(2)).toBe(` ${SPINNER_FRAMES[0]} 3   `);
    });

    it("the progress clock redraws only the editors with a running test; a batch of states redraws once", async () => {
        const s = setup();
        const open = s.show(s.openEditor());
        const other = s.show(s.openEditor(OTHER_URI));
        s.publishTests();
        s.explorer.tests.publishDiff([add(item([...ROOT, "other"], 1, OTHER_URI), NotExpandable)]);
        await flush();
        open.click(1, 2);
        await vi.waitFor(() => {
            expect(s.explorer.runs).toHaveLength(1);
        });
        const run = s.report();
        const before = open.sets();
        run.state(ADDS, Running);
        run.state(FAILS, Running);
        await flush();
        expect(open.sets()).toBe(before + 1);

        const otherSets = other.sets();
        const frames = new Set<string>();
        await vi.waitFor(() => {
            frames.add(open.gutter(2).charAt(1));
            expect(frames.size).toBeGreaterThan(2);
        });
        expect(other.sets()).toBe(otherSets);
        expect(other.gutter(1)).toBe(` ${RUN} 2   `);
    });

    it("clearing the results brings the run glyphs back", async () => {
        const s = setup();
        const open = s.show(s.openEditor());
        s.publishTests();
        await runAndFail(s, open);
        expect(open.gutter(4)).toBe(` ${ERROR} 5   `);

        s.explorer.results.clear();
        await flush();
        expect(open.gutter(4)).toBe(` ${RUN} 5   `);
    });

    it("testing.gutterEnabled off removes the glyphs and the lane, on brings them back", async () => {
        const s = setup();
        const open = s.show(s.openEditor());
        s.publishTests();
        await flush();

        s.setSetting("testing.gutterEnabled", false);
        expect(open.element.gutterWidth).toBe(6);
        expect(open.gutter(2)).toBe("  3   ");

        s.setSetting("testing.gutterEnabled", true);
        expect(open.gutter(2)).toBe(` ${RUN} 3   `);
    });

    it("another setting's change does not redraw the glyphs", async () => {
        const s = setup();
        const open = s.show(s.openEditor());
        s.publishTests();
        await flush();
        const sets = open.sets();

        s.setSetting("editor.fontSize", 20);
        expect(open.sets()).toBe(sets);
    });

    it.each([
        ["run", false, 1],
        ["run", true, 2],
        ["debug", false, 2],
        ["debug", true, 1],
        ["runWithCoverage", false, 1],
        ["runWithCoverage", true, 2],
    ])(
        "testing.defaultGutterClickAction %s, Alt %s: the test runs with profile %i (1 Run, 2 Debug; no coverage yet)",
        async (action, altKey, profileId) => {
            const s = setup({ settings: { "testing.defaultGutterClickAction": action } });
            s.addDebugProfile();
            const open = s.show(s.openEditor());
            s.publishTests();
            await flush();

            open.click(1, 2, "left", altKey);

            await vi.waitFor(() => {
                expect(s.explorer.runs).toHaveLength(1);
            });
            expect(s.explorer.runs[0].requests).toMatchObject([{ profileId, testIds: [testId(...ADDS)] }]);
            expect(s.explorer.views.shown).toHaveLength(0);
        },
    );

    it("testing.defaultGutterClickAction debug without a Debug profile runs nothing", async () => {
        const s = setup({ settings: { "testing.defaultGutterClickAction": "debug" } });
        const open = s.show(s.openEditor());
        s.publishTests();
        await flush();

        open.click(1, 2);

        await flush();
        expect(s.explorer.runs).toHaveLength(0);
    });

    it("with a Debug profile a test's menu has Debug Test after Run Test, a line's Debug All Tests", async () => {
        const s = setup();
        s.addDebugProfile();
        const open = s.show(s.openEditor());
        s.publishTests();
        s.explorer.tests.publishDiff([add(item([...SUITE, "twin"], 2), NotExpandable)]);
        await flush();

        open.click(1, 4, "right");
        expect(s.labels()).toEqual(["Run Test", "Debug Test", "Reveal in Test Explorer"]);
        s.select("Debug Test");
        await vi.waitFor(() => {
            expect(s.explorer.runs).toHaveLength(1);
        });
        expect(s.explorer.runs[0].requests).toMatchObject([{ profileId: 2, testIds: [testId(...FAILS)] }]);

        open.click(1, 2, "right");
        expect(s.labels()).toEqual(["Run All Tests", "Debug All Tests", "-", "adds", "twin"]);
        s.select("Debug All Tests");
        await vi.waitFor(() => {
            expect(s.explorer.runs).toHaveLength(2);
        });
        expect(s.explorer.runs[1].requests).toMatchObject([
            { profileId: 2, testIds: [testId(...ADDS), testId(...SUITE, "twin")] },
        ]);

        // Only the Debug profile left: no Run entries.
        s.explorer.profiles.removeProfile("vitest", 1);
        open.click(1, 4, "right");
        expect(s.labels()).toEqual(["Debug Test", "Reveal in Test Explorer"]);
        open.click(1, 2, "right");
        expect(s.labels()).toEqual(["Debug All Tests", "-", "adds", "twin"]);
    });

    it("[api:TestRunProfile.label] with several Run profiles the test's menu has Execute Using Profile..., which runs the picked one", async () => {
        const s = setup({ picks: () => 1 });
        s.addDebugProfile();
        s.explorer.profiles.addProfile(
            testProfile(TestRunProfileBitset.Run, { profileId: 3, label: "Run (slow)", isDefault: false }),
        );
        const open = s.show(s.openEditor());
        s.publishTests();
        await flush();

        open.click(1, 4, "right");
        expect(s.labels()).toEqual(["Run Test", "Debug Test", "Execute Using Profile...", "Reveal in Test Explorer"]);
        s.select("Execute Using Profile...");
        await vi.waitFor(() => {
            expect(s.explorer.runs).toHaveLength(1);
        });
        expect(s.picked).toEqual([["Run", "Run (slow)", "4"]]);
        expect(s.explorer.runs[0].requests).toMatchObject([{ profileId: 3, testIds: [testId(...FAILS)] }]);
    });

    it("testing.defaultGutterClickAction contextMenu: a left click opens the menu at the pointer instead of running", async () => {
        const s = setup({ settings: { "testing.defaultGutterClickAction": "contextMenu" } });
        const open = s.show(s.openEditor());
        s.publishTests();
        await flush();

        open.click(2, 2);

        expect(s.labels()).toEqual(["Run Test", "Reveal in Test Explorer"]);
        expect(s.explorer.views.shown.at(-1)?.getAnchor()).toEqual({ screenX: 2, screenY: 2 });
        expect(s.explorer.views.shown.at(-1)?.getOwner()).toBe(open.element);
        await flush();
        expect(s.explorer.runs).toHaveLength(0);
    });

    describe("the context menu", () => {
        it("is the line's menu: a right click on the test's line number gives the same items and selects the line", async () => {
            const s = setup();
            const open = s.show(s.openEditor());
            s.publishTests();
            await flush();
            open.element.viewState.selections = [createCursorSelection(0, 0)];

            // The lane's three columns, then the digit.
            open.click(3, 2, "right");

            expect(s.labels()).toEqual(["Run Test", "Reveal in Test Explorer"]);
            expect(open.element.viewState.selections).toEqual([createSelection(2, 0, 2, 25)]);
            // A line without a test has no test items.
            open.click(3, 3, "right");
            expect(s.labels()).toEqual([]);
        });

        it("the tests' items come first, a separator, then the extension's editor/lineNumber/context items", async () => {
            const s = setup();
            s.explorer.views.commands.register("ext.mark", () => undefined, "Add Bookmark");
            registerExtensionMenus(
                [
                    {
                        id: "test.ext",
                        manifest: {
                            name: "ext",
                            publisher: "test",
                            version: "0.0.1",
                            contributes: {
                                menus: { "editor/lineNumber/context": [{ command: "ext.mark", group: "bookmarks" }] },
                            },
                        },
                    } as unknown as IExtension,
                ],
                s.explorer.views.menuRegistry,
            );
            const open = s.show(s.openEditor());
            s.publishTests();
            await flush();

            open.click(1, 2, "right");
            expect(s.labels()).toEqual(["Run Test", "Reveal in Test Explorer", "-", "Add Bookmark"]);
            open.click(1, 3, "right");
            expect(s.labels()).toEqual(["Add Bookmark"]);
        });

        it("a left click with contextMenu leaves the selection", async () => {
            const s = setup({ settings: { "testing.defaultGutterClickAction": "contextMenu" } });
            const open = s.show(s.openEditor());
            s.publishTests();
            await flush();
            open.element.viewState.selections = [createCursorSelection(0, 3)];

            open.click(1, 2);

            expect(s.labels()).toEqual(["Run Test", "Reveal in Test Explorer"]);
            expect(open.element.viewState.selections).toEqual([createCursorSelection(0, 3)]);
        });

        it("a right click shows Run Test and Reveal in Test Explorer; Run Test runs the test", async () => {
            const s = setup();
            const open = s.show(s.openEditor());
            s.publishTests();
            await flush();

            open.click(1, 2, "right");
            expect(s.labels()).toEqual(["Run Test", "Reveal in Test Explorer"]);
            s.select("Run Test");

            await vi.waitFor(() => {
                expect(s.explorer.runs).toHaveLength(1);
            });
            expect(s.explorer.runs[0].requests[0].testIds).toEqual([testId(...ADDS)]);
        });

        it("Reveal in Test Explorer puts the explorer's cursor on the test", async () => {
            const s = setup();
            const open = s.show(s.openEditor());
            s.publishTests();
            await flush();
            s.explorer.frame();
            const shownBefore = s.explorer.views.shownViewlets.length;

            open.click(1, 4, "right");
            s.select("Reveal in Test Explorer");

            await vi.waitFor(() => {
                expect(s.explorer.component.focusedTestId).toBe(testId(...FAILS));
            });
            expect(s.explorer.views.shownViewlets.slice(shownBefore)).toEqual([
                { id: "workbench.view.extension.test", reveal: true, focus: false },
            ]);
        });

        it("a failed test offers Peek Error once its command exists, a running one Cancel Test Run", async () => {
            const s = setup();
            const open = s.show(s.openEditor());
            s.publishTests();
            await runAndFail(s, open);

            open.click(1, 4, "right");
            expect(s.labels()).toEqual(["Run Test", "Reveal in Test Explorer"]);

            const peeked: unknown[] = [];
            s.explorer.views.commands.register(PEEK_TEST_ERROR_COMMAND, (id) => peeked.push(id));
            open.click(1, 4, "right");
            expect(s.labels()).toEqual(["Run Test", "Peek Error", "Reveal in Test Explorer"]);
            s.select("Peek Error");
            expect(peeked).toEqual([testId(...FAILS)]);

            open.click(1, 2);
            await vi.waitFor(() => {
                expect(s.explorer.runs).toHaveLength(2);
            });
            s.report().state(ADDS, Running);
            await flush();
            open.click(1, 2, "right");
            expect(s.labels()).toEqual(["Run Test", "Cancel Test Run", "Reveal in Test Explorer"]);
            s.select("Cancel Test Run");
            await vi.waitFor(() => {
                expect(s.explorer.cancels).toEqual([s.explorer.runs[1].requests[0].runId]);
            });
        });

        it("testing/item/gutter items follow with the test's keys and get the test", async () => {
            const s = setup();
            const received: unknown[] = [];
            s.explorer.views.commands.register("vitest.updateSnapshot", (arg) => received.push(arg));
            s.explorer.views.menuRegistry.appendMenuItem({
                menuId: MenuId.TestItemGutter,
                command: "vitest.updateSnapshot",
                title: "Update Snapshot",
                when: "controllerId == vitest && testId == adds",
            });
            const open = s.show(s.openEditor());
            s.publishTests();
            await flush();

            open.click(1, 4, "right");
            expect(s.labels()).toEqual(["Run Test", "Reveal in Test Explorer"]);
            open.click(1, 2, "right");
            expect(s.labels()).toEqual(["Run Test", "Reveal in Test Explorer", "-", "Update Snapshot"]);
            s.select("Update Snapshot");
            expect(received).toEqual([{ $testId: testId(...ADDS) }]);
        });

        it("a failing contributed command is an error notification", async () => {
            const s = setup();
            s.explorer.views.commands.register("vitest.broken", () => {
                throw new Error("no snapshot");
            });
            s.explorer.views.menuRegistry.appendMenuItem({
                menuId: MenuId.TestItemGutter,
                command: "vitest.broken",
                title: "Broken",
            });
            const open = s.show(s.openEditor());
            s.publishTests();
            await flush();

            open.click(1, 2, "right");
            s.select("Broken");
            expect(s.toasts).toEqual(["no snapshot"]);
        });
    });

    describe("several tests on one line", () => {
        function publishOnOneLine(s: Setup, count: number, label = (i: number) => `case ${String(i)}`): void {
            s.explorer.tests.publishDiff([
                add(wireItem(ROOT, "Vitest"), Expanded),
                add(item(FILE), Expanded),
                ...Array.from({ length: count }, (_, i) =>
                    add(
                        wireItem([...FILE, `t${String(i)}`], label(i), { uri: URI, range: createRange(2, 0, 2, 5) }),
                        NotExpandable,
                    ),
                ),
            ]);
        }

        it("share one run-all glyph that runs them all; the menu has Run All Tests and a submenu per test", async () => {
            const s = setup();
            const open = s.show(s.openEditor());
            publishOnOneLine(s, 2);
            await flush();

            expect(open.gutter(2)).toBe(` ${RUN_ALL} 3   `);
            open.click(1, 2, "right");
            expect(s.labels()).toEqual(["Run All Tests", "-", "case 0", "case 1"]);
            const submenu = s.menu()[3] as MenuSubmenuEntry;
            expect(submenu.type).toBe("submenu");
            expect(s.labels((submenu.entries as () => MenuEntry[])())).toEqual(["Run Test", "Reveal in Test Explorer"]);

            s.select("Run All Tests");
            await vi.waitFor(() => {
                expect(s.explorer.runs).toHaveLength(1);
            });
            expect(s.explorer.runs[0].requests[0].testIds).toEqual([testId(...FILE, "t0"), testId(...FILE, "t1")]);
        });

        it("a suite and its test on one line: run-all, and the suite runs alone", async () => {
            const s = setup();
            const open = s.show(s.openEditor());
            s.explorer.tests.publishDiff([
                add(wireItem(ROOT, "Vitest"), Expanded),
                add(item(FILE), Expanded),
                add(item(SUITE, 2), Expanded),
                add(item(ADDS, 2), NotExpandable),
            ]);
            await flush();
            expect(open.gutter(2)).toBe(` ${RUN_ALL} 3   `);

            open.click(1, 2);
            await vi.waitFor(() => {
                expect(s.explorer.runs).toHaveLength(1);
            });
            expect(s.explorer.runs[0].requests[0].testIds).toEqual([testId(...SUITE)]);
        });

        it("without a run profile there is no Run Test nor Run All Tests; one test with a profile is enough", async () => {
            const s = setup();
            s.explorer.registerController("jest", "Jest");
            const open = s.show(s.openEditor());
            const jest = (name: string, line: number) =>
                add(wireItem(["jest", name], name, { uri: URI, range: createRange(line, 0, line, 5) }), NotExpandable);
            s.explorer.tests.publishDiff([
                add(wireItem(["jest"], "Jest"), Expanded),
                jest("single", 0),
                jest("a", 2),
                jest("b", 2),
            ]);
            s.publishTests();
            await flush();

            open.click(1, 0, "right");
            expect(s.labels()).toEqual(["Reveal in Test Explorer"]);
            open.click(1, 2, "right");
            expect(s.labels()).toEqual(["Run All Tests", "-", "a", "adds", "b"]);
            s.explorer.tests.publishDiff([{ op: 3, itemId: testId(...ADDS) }]);
            await flush();
            open.click(1, 2, "right");
            expect(s.labels()).toEqual(["a", "b"]);
        });

        it(`exactly ${String(MAX_TESTS_IN_SUBMENU)} tests are all in the menu, without "more tests..."`, async () => {
            const s = setup();
            const open = s.show(s.openEditor());
            publishOnOneLine(s, MAX_TESTS_IN_SUBMENU, (i) => `case ${String(i).padStart(2, "0")}`);
            await flush();

            open.click(1, 2, "right");
            expect(s.labels()).toHaveLength(2 + MAX_TESTS_IN_SUBMENU);
            expect(s.labels().at(-1)).toBe("case 29");
        });

        it("tests with equal labels up to their controller keep them", async () => {
            const s = setup();
            const open = s.show(s.openEditor());
            s.explorer.tests.publishDiff([
                add(wireItem(ROOT, "Vitest"), Expanded),
                add(wireItem([...ROOT, "a"], "suite"), Expanded),
                add(wireItem([...ROOT, "b"], "suite"), Expanded),
                add(wireItem([...ROOT, "a", "x"], "same", { uri: URI, range: createRange(2, 0, 2, 5) }), NotExpandable),
                add(wireItem([...ROOT, "b", "x"], "same", { uri: URI, range: createRange(2, 0, 2, 5) }), NotExpandable),
            ]);
            await flush();

            open.click(1, 2, "right");
            expect(s.labels()).toEqual(["Run All Tests", "-", "Vitest > suite > same", "Vitest > suite > same"]);
        });

        it("equal labels are told apart by their parents; a label shows its first line", async () => {
            const s = setup();
            const open = s.show(s.openEditor());
            s.explorer.tests.publishDiff([
                add(wireItem(ROOT, "Vitest"), Expanded),
                add(item(FILE), Expanded),
                add(wireItem([...FILE, "a"], "first"), Expanded),
                add(wireItem([...FILE, "b"], "second"), Expanded),
                add(wireItem([...FILE, "a", "x"], "same", { uri: URI, range: createRange(2, 0, 2, 5) }), NotExpandable),
                add(wireItem([...FILE, "b", "x"], "same", { uri: URI, range: createRange(2, 0, 2, 5) }), NotExpandable),
                add(
                    wireItem([...FILE, "c"], "multi\nline", { uri: URI, range: createRange(2, 0, 2, 5) }),
                    NotExpandable,
                ),
            ]);
            await flush();

            open.click(1, 2, "right");
            expect(s.labels()).toEqual(["Run All Tests", "-", "multi", "first > same", "second > same"]);
        });

        it(`past ${String(MAX_TESTS_IN_SUBMENU)} tests the rest are behind "more tests...", which picks a test and then an action`, async () => {
            const s = setup({ picks: (items) => (items[0].label === "Run Test" ? 0 : items.length - 1) });
            const open = s.show(s.openEditor());
            publishOnOneLine(s, MAX_TESTS_IN_SUBMENU + 2, (i) => `case ${String(i).padStart(2, "0")}`);
            await flush();

            open.click(1, 2, "right");
            const shown = s.labels();
            expect(shown).toHaveLength(2 + MAX_TESTS_IN_SUBMENU + 1);
            expect(shown.at(-2)).toBe("case 29");
            expect(shown.at(-1)).toBe("2 more tests...");
            s.select("2 more tests...");

            await vi.waitFor(() => {
                expect(s.explorer.runs).toHaveLength(1);
            });
            expect(s.picked[0]).toHaveLength(MAX_TESTS_IN_SUBMENU + 2);
            expect(s.picked[1]).toEqual(["Run Test", "Reveal in Test Explorer"]);
            expect(s.placeholders).toEqual(["Select a test to run", "case 31"]);
            expect(s.explorer.runs[0].requests[0].testIds).toEqual([testId(...FILE, "t31")]);
        });
    });

    describe('"more tests..."', () => {
        function publishMany(s: Setup): void {
            s.explorer.tests.publishDiff([
                add(wireItem(ROOT, "Vitest"), Expanded),
                add(item(FILE), Expanded),
                ...Array.from({ length: MAX_TESTS_IN_SUBMENU + 1 }, (_, i) =>
                    add(
                        wireItem([...FILE, `t${String(i)}`], `case ${String(i).padStart(2, "0")}`, {
                            uri: URI,
                            range: createRange(2, 0, 2, 5),
                        }),
                        NotExpandable,
                    ),
                ),
            ]);
        }

        it.each([
            ["the test", 0],
            ["the action", 1],
        ])("dismissing the pick of %s runs nothing", async (_, dismissed) => {
            const s = setup({ picks: (items) => (s.picked.length - 1 === dismissed ? -1 : 0) });
            const open = s.show(s.openEditor());
            publishMany(s);
            await flush();

            open.click(1, 2, "right");
            s.select("1 more tests...");
            await vi.waitFor(() => {
                expect(s.picked).toHaveLength(dismissed + 1);
            });
            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(s.picked).toHaveLength(dismissed + 1);
            expect(s.explorer.runs).toHaveLength(0);
        });

        it("the actions are the test's menu items without the separator", async () => {
            const s = setup({ picks: (items) => (items[0].label === "Run Test" ? 2 : 0) });
            const received: unknown[] = [];
            s.explorer.views.commands.register("vitest.updateSnapshot", (arg) => received.push(arg));
            s.explorer.views.menuRegistry.appendMenuItem({
                menuId: MenuId.TestItemGutter,
                command: "vitest.updateSnapshot",
                title: "Update Snapshot",
            });
            const open = s.show(s.openEditor());
            publishMany(s);
            await flush();

            open.click(1, 2, "right");
            s.select("1 more tests...");
            await vi.waitFor(() => {
                expect(received).toHaveLength(1);
            });
            expect(s.picked[1]).toEqual(["Run Test", "Reveal in Test Explorer", "Update Snapshot"]);
            expect(received).toEqual([{ $testId: testId(...FILE, "t0") }]);
        });
    });

    describe("edits and diffs", () => {
        it("a glyph rides its line through an edit and keeps it when the results come", async () => {
            const s = setup();
            const open = s.show(s.openEditor());
            s.publishTests();
            await flush();

            open.element.viewState.document.applyEdits([createTextEdit(createRange(0, 0, 0, 0), "// top\n")]);
            expect(open.gutter(3)).toBe(` ${RUN} 4   `);

            open.click(1, 5);
            await vi.waitFor(() => {
                expect(s.explorer.runs).toHaveLength(1);
            });
            expect(s.explorer.runs[0].requests[0].testIds).toEqual([testId(...FAILS)]);
            const run = s.report();
            run.state(FAILS, Failed);
            run.end();
            await vi.waitFor(() => {
                expect(open.gutter(5)).toBe(` ${ERROR} 6   `);
            });
            expect(open.gutter(4)).toBe("   5   ");
        });

        it("a new range from the extension moves the glyph; a removed test takes its glyph along", async () => {
            const s = setup();
            const open = s.show(s.openEditor());
            s.publishTests();
            await flush();

            s.explorer.tests.publishDiff([update(ADDS, { range: createRange(3, 0, 3, 4) })]);
            await flush();
            expect(open.gutter(2)).toBe("   3   ");
            expect(open.gutter(3)).toBe(` ${RUN} 4   `);

            s.explorer.tests.publishDiff([{ op: 3, itemId: testId(...FAILS) }]);
            await flush();
            expect(open.gutter(4)).toBe("   5   ");
        });

        it("tests without a range have no glyph", async () => {
            const s = setup();
            const open = s.show(s.openEditor());
            s.explorer.tests.publishDiff([
                add(wireItem(ROOT, "Vitest"), Expanded),
                add(wireItem(FILE, "math.test.ts", { uri: URI }), Expanded),
            ]);
            await flush();
            expect(open.element.gutterWidth).toBe(6);
        });
    });

    describe("editors", () => {
        it("an editor opened after the tests arrive gets its glyphs; a closed one is left alone", async () => {
            const s = setup();
            s.publishTests();
            const open = s.show(s.openEditor());
            expect(open.gutter(2)).toBe(` ${RUN} 3   `);

            s.close(open);
            s.explorer.tests.publishDiff([{ op: 3, itemId: testId(...ADDS) }]);
            await flush();
            expect(open.gutter(2)).toBe(` ${RUN} 3   `);
            open.click(1, 2);
            await flush();
            expect(s.explorer.runs).toHaveLength(0);
        });

        it("editors open before it starts get their glyphs", async () => {
            const s = setup();
            s.decorations.dispose();
            s.publishTests();
            const open = s.show(s.openEditor());
            expect(open.element.gutterWidth).toBe(6);

            s.start();
            expect(open.gutter(2)).toBe(` ${RUN} 3   `);
        });

        it("another editor opening does not attach the open one again: a click runs once", async () => {
            const s = setup();
            const open = s.show(s.openEditor());
            s.show(s.openEditor(OTHER_URI));
            s.publishTests();
            await flush();

            open.click(1, 2);
            await vi.waitFor(() => {
                expect(s.explorer.runs).toHaveLength(1);
            });
            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(s.explorer.runs).toHaveLength(1);
        });

        it("an editor opened after the file's tests arrive resolves them", async () => {
            const s = setup();
            s.explorer.tests.publishDiff([
                add(wireItem(ROOT, "Vitest"), Expanded),
                add(wireItem(["vitest", "math"], "math", { uri: URI }), Expandable),
            ]);
            await flush();
            expect(s.explorer.expands).toEqual([]);

            s.show(s.openEditor());
            expect(s.explorer.expands).toEqual([[testId("vitest", "math"), 1]]);
        });

        it("the large-file mode resolves nothing until it is left", async () => {
            const s = setup();
            const open = s.openEditor();
            open.editor.isTooLargeForTokenization = true;
            s.show(open);
            s.explorer.tests.publishDiff([
                add(wireItem(ROOT, "Vitest"), Expanded),
                add(wireItem(["vitest", "math"], "math", { uri: URI }), Expandable),
            ]);
            await flush();
            expect(s.explorer.expands).toEqual([]);

            open.editor.isTooLargeForTokenization = false;
            open.largeFileLeft.fire();
            expect(s.explorer.expands).toEqual([[testId("vitest", "math"), 1]]);
        });

        it("the large-file mode has no glyphs until it is left", async () => {
            const s = setup();
            s.publishTests();
            const open = s.openEditor();
            open.editor.isTooLargeForTokenization = true;
            s.show(open);
            expect(open.element.gutterWidth).toBe(6);

            open.editor.isTooLargeForTokenization = false;
            open.largeFileLeft.fire();
            expect(open.gutter(2)).toBe(` ${RUN} 3   `);
        });

        it("the tests over the file resolve their children: the file's own and its folders', not other files'", async () => {
            const s = setup();
            s.show(s.openEditor());
            s.explorer.tests.publishDiff([
                add(wireItem(ROOT, "Vitest"), Expanded),
                add(wireItem(["vitest", "w"], "w", { uri: "file:///w/" }), Expandable),
                add(wireItem(["vitest", "src"], "src", { uri: "file:///w/src" }), Expandable),
                add(wireItem(["vitest", "lib"], "lib", { uri: "file:///w/lib/" }), Expandable),
                add(wireItem(["vitest", "math"], "math", { uri: URI }), Expandable),
                add(wireItem(["vitest", "other"], "other", { uri: OTHER_URI }), Expandable),
            ]);
            await flush();

            expect(s.explorer.expands).toEqual([
                [testId("vitest", "w"), 1],
                [testId("vitest", "src"), 1],
                [testId("vitest", "math"), 1],
            ]);
            s.explorer.tests.publishDiff([update(["vitest", "lib"], { label: "lib!" })]);
            await flush();
            expect(s.explorer.expands).toHaveLength(3);
            // The other file's editor resolves its own; the open one does not resolve again.
            s.show(s.openEditor(OTHER_URI));
            expect(s.explorer.expands.slice(3)).toEqual([
                [testId("vitest", "w"), 1],
                [testId("vitest", "src"), 1],
                [testId("vitest", "other"), 1],
            ]);
        });
    });

    it("without a Nerd Font the glyphs are Unicode; switching the font redraws them", async () => {
        const icons = new SwitchableIcons();
        const s = setup({ icons });
        const open = s.show(s.openEditor());
        s.publishTests();
        await flush();
        expect(open.gutter(2)).toBe(" ▷ 3   ");

        icons.useNerdFont();
        expect(open.gutter(2)).toBe(` ${RUN} 3   `);
    });

    it("disposed, it leaves the editors alone", async () => {
        const s = setup();
        const open = s.show(s.openEditor());
        s.decorations.dispose();
        s.publishTests();
        await flush();
        expect(open.element.gutterWidth).toBe(6);
    });

    it("disposed, it stops listening to the editors' clicks", async () => {
        const s = setup();
        const open = s.show(s.openEditor());
        s.publishTests();
        await flush();
        s.decorations.dispose();

        open.click(1, 2);
        open.largeFileLeft.fire();
        await flush();
        expect(s.explorer.runs).toHaveLength(0);
        expect(s.explorer.expands).toEqual([]);
    });
});
