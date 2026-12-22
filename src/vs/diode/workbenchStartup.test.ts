import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness } from "../../TestUtils/AppTestHarness.ts";
import { makeLogger } from "../../TestUtils/configurationLayersFixture.ts";
import { encodedResult, tokenMetadata } from "../../TestUtils/encodedTokens.ts";
import type { ITempWorkspace } from "../../TestUtils/TempWorkspace.ts";
import { createTempWorkspace } from "../../TestUtils/TempWorkspace.ts";
import { TestApp } from "../../TestUtils/TestApp.ts";
import { enablePerformanceMarks, getMarks, resetPerformanceMarks } from "../base/common/performance.ts";
import { Uri } from "../base/common/uri.ts";
import { LanguageServiceDIToken, NULL_LANGUAGE_SERVICE } from "../editor/common/languages/iLanguageService.ts";
import { NULL_STATE } from "../editor/common/languages/iState.ts";
import { TokenizationRegistryDIToken } from "../editor/common/languages/tokenizationRegistry.ts";
import { MenuId } from "../platform/actions/common/menuId.ts";
import { MenuRegistryDIToken } from "../platform/actions/common/menuRegistry.ts";
import { CommandRegistryDIToken } from "../platform/commands/common/commandRegistry.ts";
import type { IStartupTargets, IStartupWorkspace } from "../platform/environment/node/startupTargets.ts";
import { resolveUserDataPaths } from "../platform/environment/node/userDataPaths.ts";
import type { IExtension } from "../platform/extensions/common/iExtension.ts";
import { KeybindingRegistryDIToken } from "../platform/keybinding/common/keybindingRegistry.ts";
import { LabelServiceDIToken } from "../platform/label/common/label.ts";
import type { ILogger } from "../platform/log/common/iLogger.ts";
import type { IStateService } from "../platform/state/common/iStateService.ts";
import { StateServiceDIToken } from "../platform/state/common/iStateService.ts";
import { loadState } from "../platform/state/node/stateService.ts";
import { computeThemeVars } from "../platform/theme/browser/themeStyleVars.ts";
import { IWorkspaceContextServiceDIToken } from "../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { ExtensionViewWelcomesDIToken } from "../workbench/api/browser/extensionViewWelcomes.ts";
import { DiffEditorPane2 } from "../workbench/browser/parts/editor/diffEditorPane2.ts";
import { TextEditorPane } from "../workbench/browser/parts/editor/textEditorPane.ts";
import { WorkbenchComponentDIToken } from "../workbench/browser/workbenchComponent.ts";
import { SnippetsServiceDIToken } from "../workbench/contrib/snippets/browser/snippetsService.ts";
import { EditorServiceDIToken } from "../workbench/services/editor/common/editorService.ts";
import { LifecycleServiceDIToken } from "../workbench/services/lifecycle/browser/lifecycleService.ts";
import { NotificationServiceDIToken } from "../workbench/services/notification/browser/notificationService.ts";
import { TerminalEnvironmentServiceDIToken } from "../workbench/services/terminalEnvironment/node/terminalEnvironmentService.ts";
import { ThemeServiceDIToken } from "../workbench/services/themes/common/themeTokens.ts";

import { createTestContainer } from "./modules/testProfile.ts";
import type { IWorkbenchStartupHost } from "./workbenchStartup.ts";
import { startWorkbench } from "./workbenchStartup.ts";

const NO_TARGETS: IStartupTargets = {
    folder: undefined,
    folders: [],
    workspaceFile: undefined,
    files: [],
    diff: undefined,
};

const MENU_EXTENSION: IExtension = {
    id: "test.menus",
    location: "user:test.menus/",
    isBuiltin: false,
    manifest: {
        name: "menus",
        publisher: "test",
        version: "1.0.0",
        engines: { vscode: "*" },
        contributes: {
            commands: [{ command: "test.menus.doThing", title: "Do Thing" }],
            menus: { "editor/context": [{ command: "test.menus.doThing", group: "navigation" }] },
        },
    },
};

const KEYBINDING_EXTENSION: IExtension = {
    id: "test.keys",
    location: "user:test.keys/",
    isBuiltin: false,
    manifest: {
        name: "keys",
        publisher: "test",
        version: "1.0.0",
        engines: { vscode: "*" },
        contributes: { keybindings: [{ key: "ctrl+p", command: "test.keys.open" }] },
    },
};

interface IStartup {
    readonly container: ReturnType<typeof createTestContainer>["container"];
    readonly log: string[];
    readonly preloaded: (readonly string[])[];
    /** Calls the callbacks deferred by `afterNextFrame` so far. */
    nextFrame(): void;
    testApp(): TestApp | undefined;
    run(
        targets: IStartupTargets,
        extensions?: readonly IExtension[],
        workspace?: IStartupWorkspace,
        extensionsLogger?: ILogger,
    ): Promise<void>;
}

/** What `readExtensionFile` finds, by virtual path. */
const EXTENSION_FILES: Readonly<Record<string, string>> = {
    "ext/snippets/plain.code-snippets": JSON.stringify({ Hello: { prefix: "hello", body: "hello ${1:world}" } }),
};

function setup(stateService?: IStateService): IStartup {
    const { container, bindApp } = createTestContainer();
    if (stateService !== undefined) container.bind(StateServiceDIToken, () => stateService);
    const log: string[] = [];
    const preloaded: (readonly string[])[] = [];
    let deferred: (() => void)[] = [];
    let testApp: TestApp | undefined;
    const lifecycle = container.get(LifecycleServiceDIToken);
    lifecycle.onDidChangePhase((phase) => log.push(`phase:${phase}`));
    const host: IWorkbenchStartupHost = {
        attachRoot: () => log.push("attachRoot"),
        run: () => {
            log.push("run");
            const workbench = container.get(WorkbenchComponentDIToken);
            const theme = container.get(ThemeServiceDIToken).theme;
            testApp = TestApp.create(workbench.view, new Size(80, 24), computeThemeVars(theme));
            bindApp(testApp.app);
        },
        afterMounted: () => {
            log.push("afterMounted");
            return Promise.resolve();
        },
        preloadGrammars: (files) => {
            log.push("preloadGrammars");
            preloaded.push(files);
            return Promise.resolve();
        },
        startExtensions: () => {
            log.push("startExtensions");
        },
        afterNextFrame: (callback) => {
            log.push("afterNextFrame");
            deferred.push(callback);
        },
    };
    return {
        container,
        log,
        preloaded,
        nextFrame: () => {
            const due = deferred;
            deferred = [];
            for (const callback of due) callback();
        },
        testApp: () => testApp,
        run: (targets, extensions = [], workspace, extensionsLogger) =>
            startWorkbench(
                container,
                {
                    targets,
                    extensions,
                    readExtensionFile: (location) => Promise.resolve(EXTENSION_FILES[location] ?? ""),
                    ...(workspace !== undefined ? { workspace } : {}),
                    ...(extensionsLogger !== undefined ? { extensionsLogger } : {}),
                },
                host,
            ),
    };
}

function workspaceFolders(startup: IStartup): string[] {
    return startup.container
        .get(IWorkspaceContextServiceDIToken)
        .getWorkspace()
        .folders.map((f) => f.uri.fsPath);
}

describe("startWorkbench", () => {
    let ws: ITempWorkspace;

    beforeEach(() => {
        ws = createTempWorkspace({ files: { "a.ts": "one\ntwo\nthree\n", "b.ts": "b\n" } });
    });

    afterEach(() => {
        ws.dispose();
        resetPerformanceMarks();
    });

    it("runs steps and phases in startup order; extensions and eventually only after the highlighted frame", async () => {
        const startup = setup();
        const tmuxProbe = vi.spyOn(startup.container.get(TerminalEnvironmentServiceDIToken), "detectTmuxClient");

        await startup.run(NO_TARGETS);

        expect(startup.log).toEqual([
            "attachRoot",
            "phase:ready",
            "run",
            "afterMounted",
            "preloadGrammars",
            "phase:restored",
            "afterNextFrame",
        ]);
        // The first frame (with text) releases the tokenizers and defers the rest by one more frame.
        startup.nextFrame();
        expect(startup.log.at(-1)).toBe("afterNextFrame");
        expect(startup.container.get(LifecycleServiceDIToken).phase).toBe("restored");
        expect(tmuxProbe).not.toHaveBeenCalled();
        // The second one (highlighted): tmux poll, extensions, then `eventually`.
        startup.nextFrame();
        expect(tmuxProbe).toHaveBeenCalledOnce();
        expect(startup.log.slice(-2)).toEqual(["startExtensions", "phase:eventually"]);
        expect(startup.container.get(LifecycleServiceDIToken).phase).toBe("eventually");
    });

    it("sets the startup ladder marks the bench reads", async () => {
        enablePerformanceMarks();
        const startup = setup();

        await startup.run({ ...NO_TARGETS, files: [{ path: ws.path("a.ts") }] });
        startup.nextFrame();
        startup.nextFrame();

        // Services set their own marks along the way too (`textfile:read`, `frame`) — check the ladder only.
        const marks = getMarks().filter((m) => m.name.startsWith("workbench:") || m.name.startsWith("main:"));
        expect(marks.map((m) => m.name)).toEqual([
            "workbench:mounted",
            "workbench:activated",
            "main:grammars-preloaded",
            "main:files-opened",
            "main:startup-complete",
        ]);
        expect(marks.find((m) => m.name === "main:files-opened")?.detail).toEqual({ files: 1 });
    });

    it("extension keybindings register before mount and override the builtin chord", async () => {
        const startup = setup();

        await startup.run(NO_TARGETS, [KEYBINDING_EXTENSION]);

        const resolution = startup.container.get(KeybindingRegistryDIToken).resolveKey({
            key: "p",
            ctrlKey: true,
            shiftKey: false,
            altKey: false,
            metaKey: false,
        });
        expect(resolution).toMatchObject({ kind: "command", commandId: "test.keys.open" });
    });

    it("an extension's resourceLabelFormatters register at startup — the label service names its scheme", async () => {
        const startup = setup();
        const gitlens: IExtension = {
            ...MENU_EXTENSION,
            id: "test.labels",
            manifest: {
                ...MENU_EXTENSION.manifest,
                contributes: {
                    resourceLabelFormatters: [
                        { scheme: "gitlens", authority: "*", formatting: { label: "${path} (${query.ref})" } },
                    ],
                },
            },
        };

        await startup.run(NO_TARGETS, [gitlens]);

        const revision = Uri.from({
            scheme: "gitlens",
            authority: "repo",
            path: "/src/a.ts",
            query: '{"ref":"1a2b3c4"}',
        });
        expect(startup.container.get(LabelServiceDIToken).getUriBasenameLabel(revision)).toBe("a.ts (1a2b3c4)");
    });

    it("extension menu items register at startup — the popup already sees them", async () => {
        const startup = setup();

        await startup.run(NO_TARGETS, [MENU_EXTENSION]);

        // The label comes from the command registry, and extension command titles are registered by
        // the host on activation — there is none here, so the item shows the id. What matters is that
        // the manifest item IS in the menu.
        const labels = startup.container
            .get(MenuRegistryDIToken)
            .getMenuItems(MenuId.EditorContext)
            .map((entry) => (entry.type === "separator" ? "─" : entry.label));
        expect(labels).toContain("test.menus.doThing");
    });

    it("extension views get `<view>.focus` at startup: running it raises a warning toast", async () => {
        const startup = setup();
        const chat: IExtension = {
            ...MENU_EXTENSION,
            id: "test.chat",
            manifest: {
                ...MENU_EXTENSION.manifest,
                displayName: "Chat",
                contributes: { views: { chat: [{ id: "test.chat.view", name: "chat", type: "webview" }] } },
            },
        };

        await startup.run(NO_TARGETS, [chat]);
        startup.container.get(CommandRegistryDIToken).execute("test.chat.view.focus");

        expect(startup.container.get(NotificationServiceDIToken).passive()).toMatchObject([
            {
                severity: "warn",
                message: `Chat: view "chat" is a webview — webviews can't be shown in the terminal`,
                modal: false,
                items: [],
            },
        ]);
    });

    it("viewsWelcome entries register at startup: the empty extension view shows them", async () => {
        const startup = setup();
        const bookmarks: IExtension = {
            ...MENU_EXTENSION,
            id: "test.bookmarks",
            manifest: {
                ...MENU_EXTENSION.manifest,
                contributes: {
                    views: { explorer: [{ id: "test.bookmarks.view", name: "Bookmarks" }] },
                    viewsWelcome: [{ view: "test.bookmarks.view", contents: "No bookmarks yet." }],
                },
            },
        };

        await startup.run(NO_TARGETS, [bookmarks]);

        expect(startup.container.get(ExtensionViewWelcomesDIToken).getWelcome("test.bookmarks.view")).not.toBeNull();
    });

    it("snippets contributions register at startup and are read through readExtensionFile", async () => {
        const startup = setup();
        const snippets: IExtension = {
            ...MENU_EXTENSION,
            id: "test.snippets",
            location: "ext/",
            manifest: {
                ...MENU_EXTENSION.manifest,
                contributes: { snippets: [{ language: "plaintext", path: "./snippets/plain.code-snippets" }] },
            },
        };

        await startup.run(NO_TARGETS, [snippets]);

        const found = await startup.container.get(SnippetsServiceDIToken).getSnippets("plaintext", "/a.txt");
        expect(found.map((snippet) => snippet.prefix)).toEqual(["hello"]);
    });

    it("a broken snippets contribution is a warning in the extensions log", async () => {
        const startup = setup();
        const logger = makeLogger();
        const snippets: IExtension = {
            ...MENU_EXTENSION,
            id: "test.snippets",
            location: "ext/",
            manifest: { ...MENU_EXTENSION.manifest, contributes: { snippets: [{ language: "plaintext" }] } },
        };

        await startup.run(NO_TARGETS, [snippets], undefined, logger);

        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("test.snippets"));
    });

    it("workspace folder is set before mount (present by the ready phase)", async () => {
        const startup = setup();
        const lifecycle = startup.container.get(LifecycleServiceDIToken);
        let foldersAtReady: string[] = [];
        lifecycle.onDidChangePhase((phase) => {
            if (phase === "ready") foldersAtReady = workspaceFolders(startup);
        });

        await startup.run({ ...NO_TARGETS, folder: ws.dir });

        expect(foldersAtReady).toEqual([ws.dir]);
    });

    it("workspace file opens before mount: folders from the file, workspace state", async () => {
        const startup = setup();
        const lifecycle = startup.container.get(LifecycleServiceDIToken);
        let stateAtReady = "";
        lifecycle.onDidChangePhase((phase) => {
            if (phase === "ready") {
                stateAtReady = startup.container.get(IWorkspaceContextServiceDIToken).getWorkbenchState();
            }
        });
        const file = ws.path("web.code-workspace");

        const contents = {
            folders: [
                { path: ws.dir, name: "ws" },
                { path: ws.path("lib"), name: "lib" },
            ],
        };

        await startup.run({ ...NO_TARGETS, workspaceFile: file }, [], { file, contents });

        expect(stateAtReady).toBe("workspace");
        expect(workspaceFolders(startup)).toEqual([ws.dir, ws.path("lib")]);
        expect(startup.container.get(IWorkspaceContextServiceDIToken).getWorkspace().configuration?.fsPath).toBe(file);
    });

    it("without a folder the window is empty: restores no session and warms nothing", async () => {
        const startup = setup();

        await startup.run(NO_TARGETS);

        expect(startup.preloaded).toEqual([[]]);
        expect(workspaceFolders(startup)).toEqual([]);
        expect(startup.container.get(EditorServiceDIToken).editorGroups.activeGroup.getPanes()).toEqual([]);
    });

    it("folder without files: warms what the session restores (nothing in the test store)", async () => {
        const startup = setup();

        await startup.run({ ...NO_TARGETS, folder: ws.dir });

        expect(startup.preloaded).toEqual([[]]);
    });

    it("explicit files warm before opening, open in order, --goto puts the cursor in the last one", async () => {
        const startup = setup();
        const a = ws.path("a.ts");
        const b = ws.path("b.ts");
        let opened = -1;
        startup.log.push = (entry: string): number => {
            if (entry === "preloadGrammars")
                opened = startup.container.get(EditorServiceDIToken).editorGroups.activeGroup.getPanes().length;
            return Array.prototype.push.call(startup.log, entry);
        };

        await startup.run({ ...NO_TARGETS, files: [{ path: b }, { path: a, line: 2, column: 3 }] });

        expect(opened).toBe(0);
        expect(startup.preloaded).toEqual([[b, a]]);
        const panes = startup.container.get(EditorServiceDIToken).editorGroups.activeGroup.getPanes();
        expect(panes.map((p) => (p as TextEditorPane).uri.fsPath)).toEqual([b, a]);
        const active = startup.container.get(EditorServiceDIToken).getActiveEditor();
        expect(active?.uri.fsPath).toBe(a);
        expect([active?.primaryCursorLine, active?.primaryCursorColumn]).toEqual([1, 2]);
    });

    it("the text frame does not wait for tokenization: the grammar warms before opening, the next frame tokenizes", async () => {
        const startup = setup();
        startup.container.bind(LanguageServiceDIToken, () => ({
            ...NULL_LANGUAGE_SERVICE,
            getLanguageIdForResource: () => "typescript",
        }));
        const tokenized: string[] = [];
        const registry = startup.container.get(TokenizationRegistryDIToken);
        registry.registerLazy("typescript", () =>
            Promise.resolve({
                getInitialState: () => NULL_STATE,
                tokenizeEncoded: (line: string) => {
                    tokenized.push(line);
                    return encodedResult([[0, tokenMetadata()]], NULL_STATE);
                },
            }),
        );
        const preload = registry.load("typescript");

        await startup.run({ ...NO_TARGETS, files: [{ path: ws.path("a.ts") }] });
        await preload;
        const app = startup.testApp();
        app?.render();

        expect(app?.backend.screenToString()).toContain("three");
        expect(tokenized).toEqual([]);

        startup.nextFrame();
        app?.render();

        expect(tokenized).toEqual(["one", "two", "three", ""]);
        // Background `eventually` work comes only after the highlighted frame, not before it.
        expect(startup.container.get(LifecycleServiceDIToken).phase).toBe("restored");
        startup.nextFrame();
        expect(startup.container.get(LifecycleServiceDIToken).phase).toBe("eventually");
    });

    it("--goto without a column puts the cursor at line start", async () => {
        const startup = setup();
        const a = ws.path("a.ts");

        await startup.run({ ...NO_TARGETS, files: [{ path: a, line: 3 }] });

        const active = startup.container.get(EditorServiceDIToken).getActiveEditor();
        expect([active?.primaryCursorLine, active?.primaryCursorColumn]).toEqual([2, 0]);
    });

    describe("saved session", () => {
        let userData: ITempWorkspace;
        let writers: IStateService[];

        beforeEach(() => {
            userData = createTempWorkspace({ prefix: "diode-startup-userdata-" });
            writers = [];
        });

        afterEach(() => {
            // Silence the writers BEFORE removing the directory: a debounced write firing
            // after `rmSync` recreates it.
            for (const writer of writers) writer.dispose();
            userData.dispose();
        });

        function newState(): IStateService {
            const state = loadState(resolveUserDataPaths({ homedir: "/never", userDataDir: userData.dir }));
            writers.push(state);
            return state;
        }

        function seedSession(folder: string | undefined, files: readonly string[]): void {
            const state = newState();
            const h = createAppTestHarness({ workspaceFolder: folder, stateService: state });
            for (const file of files) h.workbench.openFile(file);
            state.flushSync();
            h.dispose();
        }

        function openPaths(startup: IStartup): string[] {
            return startup.container
                .get(EditorServiceDIToken)
                .editorGroups.activeGroup.getPanes()
                .map((p) => (p as TextEditorPane).uri.fsPath);
        }

        it("folder without files: session files warm before opening and are restored", async () => {
            const a = ws.path("a.ts");
            const b = ws.path("b.ts");
            seedSession(ws.dir, [a, b]);
            const startup = setup(newState());

            await startup.run({ ...NO_TARGETS, folder: ws.dir });

            expect(startup.preloaded).toEqual([[a, b]]);
            expect(openPaths(startup)).toEqual([a, b]);
            expect(startup.testApp()?.focusedElement?.constructor.name).toBe("EditorElement");
        });

        it("a .code-workspace without folders has a session of its own and restores it", async () => {
            const a = ws.path("a.ts");
            const file = ws.path("web.code-workspace");
            const contents = { folders: [] };
            const state = newState();
            const h = createAppTestHarness({ workspaceFolder: undefined, stateService: state });
            h.workbench.openWorkspaceFile(file, contents);
            h.workbench.openFile(a);
            state.flushSync();
            h.dispose();
            const startup = setup(newState());

            await startup.run({ ...NO_TARGETS, workspaceFile: file }, [], { file, contents });

            expect(startup.preloaded).toEqual([[a]]);
            expect(openPaths(startup)).toEqual([a]);
        });

        it("explicit files override the session", async () => {
            const a = ws.path("a.ts");
            const b = ws.path("b.ts");
            seedSession(ws.dir, [a]);
            const startup = setup(newState());

            await startup.run({ ...NO_TARGETS, folder: ws.dir, files: [{ path: b }] });

            expect(startup.preloaded).toEqual([[b]]);
            expect(openPaths(startup)).toEqual([b]);
        });

        it("diff overrides the session", async () => {
            const a = ws.path("a.ts");
            const b = ws.path("b.ts");
            seedSession(ws.dir, [a]);
            const startup = setup(newState());

            await startup.run({ ...NO_TARGETS, folder: ws.dir, diff: { original: a, modified: b } });

            expect(startup.preloaded).toEqual([[a, b]]);
            expect(startup.container.get(EditorServiceDIToken).editorGroups.activeGroup.getPanes()).toHaveLength(1);
        });

        it("an empty window has no session, even if the previous empty window opened something", async () => {
            seedSession(undefined, [ws.path("a.ts")]);
            const startup = setup(newState());

            await startup.run(NO_TARGETS);

            expect(startup.preloaded).toEqual([[]]);
            expect(openPaths(startup)).toEqual([]);
        });
    });

    it("diff opens via the vscode.diff command, both sides warm", async () => {
        const startup = setup();
        const a = ws.path("a.ts");
        const b = ws.path("b.ts");

        await startup.run({ ...NO_TARGETS, folder: ws.dir, files: [{ path: a }], diff: { original: a, modified: b } });

        expect(startup.preloaded).toEqual([[a, b]]);
        const panes = startup.container.get(EditorServiceDIToken).editorGroups.activeGroup.getPanes();
        expect(panes).toHaveLength(1);
        expect(panes[0]).toBeInstanceOf(DiffEditorPane2);
    });
});
