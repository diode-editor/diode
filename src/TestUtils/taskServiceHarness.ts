import { vi } from "vitest";

import { Uri } from "../vs/base/common/uri.ts";
import type { IRange } from "../vs/editor/common/core/iRange.ts";
import { CommandRegistry } from "../vs/platform/commands/common/commandRegistry.ts";
import { IConfigurationServiceDIToken } from "../vs/platform/configuration/common/iConfigurationServiceDIToken.ts";
import { ContextKeyService } from "../vs/platform/contextkey/common/contextKeyService.ts";
import { type IFileContent, type IFileService, IFileServiceDIToken } from "../vs/platform/files/common/files.ts";
import type { ServiceAccessor, Token } from "../vs/platform/instantiation/common/diContainer.ts";
import type { ILogService } from "../vs/platform/log/common/iLogService.ts";
import { MarkerService } from "../vs/platform/markers/common/markerService.ts";
import { ProgressService, ProgressServiceDIToken } from "../vs/platform/progress/common/progressService.ts";
import { StateFileStore } from "../vs/platform/state/node/stateService.ts";
import type {
    IWorkspaceContextService,
    IWorkspaceFolder,
} from "../vs/platform/workspace/common/iWorkspaceContextService.ts";
import { IWorkspaceContextServiceDIToken } from "../vs/platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { findWorkspaceFolder } from "../vs/platform/workspace/common/workspaceFolder.ts";
import {
    type InputBoxOptions,
    type QuickInputService,
    QuickInputServiceDIToken,
    type QuickPickOptions,
} from "../vs/workbench/browser/parts/quickinput/quickInputService.ts";
import { makeViewsHarness } from "../vs/workbench/browser/parts/views/viewsService.testUtils.ts";
import type { QuickPickItem } from "../vs/workbench/common/quickPickItem.ts";
import { TaskService, TaskServiceDIToken } from "../vs/workbench/contrib/tasks/browser/taskService.ts";
import {
    type IContributingExtension,
    ProblemMatcherRegistry,
} from "../vs/workbench/contrib/tasks/common/problemMatcherRegistry.ts";
import { TerminalService } from "../vs/workbench/contrib/terminal/browser/terminalService.ts";
import type { ITerminalSessionOptions } from "../vs/workbench/contrib/terminal/common/terminalSessionFactory.ts";
import { ConfigurationResolverService } from "../vs/workbench/services/configurationResolver/browser/configurationResolverService.ts";
import type { DialogService } from "../vs/workbench/services/dialogs/browser/dialogService.ts";
import { EditorServiceDIToken, type IEditorService } from "../vs/workbench/services/editor/common/editorService.ts";
import {
    NotificationService,
    NotificationServiceDIToken,
} from "../vs/workbench/services/notification/browser/notificationService.ts";
import type { OutputService } from "../vs/workbench/services/output/common/outputService.ts";

import { FakeEditorTerminals } from "./FakeEditorTerminals.ts";
import { FakeTerminalSurface } from "./FakeTerminalSurface.ts";
import { TASK_FOLDER } from "./taskFixtures.ts";
import { createTestConfigurationService } from "./testConfigurationService.ts";
import { createLoggerSpy } from "./themeExtensionFixture.ts";

export interface ITaskServiceHarnessOptions {
    readonly settings?: Readonly<Record<string, unknown>>;
    /** `undefined` — no file. */
    readonly tasksJson?: string;
    /** The settings file of the folder in a `.code-workspace` window. */
    readonly folderSettings?: Record<string, unknown>;
    /** `null` — a window without a folder. */
    readonly folder?: IWorkspaceFolder | null;
    /** A `.code-workspace` window of these folders; `files` — the texts on disk by path, the workspace file's too. */
    readonly workspace?: {
        readonly file: string;
        readonly folders: readonly IWorkspaceFolder[];
        readonly files: Readonly<Record<string, string>>;
    };
    /** Registered into the matcher registry; `null` — not registered yet (the registry is not ready). */
    readonly matcherExtensions?: readonly IContributingExtension[] | null;
}

export interface IFakeOpenedEditor {
    readonly uri: Uri;
    readonly goToPosition: ReturnType<typeof vi.fn<(line: number, column?: number) => void>>;
    readonly viewState: { readonly revealRangeByType: ReturnType<typeof vi.fn<(range: IRange, type: string) => void>> };
}

export function buildTaskServiceHarness(options: ITaskServiceHarnessOptions = {}) {
    const views = makeViewsHarness();
    const sessions: FakeTerminalSurface[] = [];
    const factoryCalls: ITerminalSessionOptions[] = [];
    let nextPid = 100;
    const terminals = new TerminalService(views.service, createTestConfigurationService({}), (o) => {
        factoryCalls.push(o);
        const session = new FakeTerminalSurface(o.shell ?? "/bin/sh", nextPid++);
        sessions.push(session);
        return session;
    });
    views.service.attachRegisteredContainers();
    const configuration = createTestConfigurationService(
        options.settings ?? {},
        options.folderSettings && [{ uri: TASK_FOLDER.uri, settings: options.folderSettings }],
    );
    const folder = options.folder === null ? undefined : (options.folder ?? TASK_FOLDER);
    const folders = options.workspace?.folders ?? (folder === undefined ? [] : [folder]);
    const texts = new Map(
        Object.entries(options.workspace?.files ?? {}).map(([path, text]) => [Uri.file(path).toString(), text]),
    );
    /** tasks.json of the first folder. */
    const tasksJsonKey = Uri.joinPath(folders.at(0)?.uri ?? TASK_FOLDER.uri, ".diode/tasks.json").toString();
    const setText = (key: string, text: string): void => {
        texts.set(key, text);
    };
    if (options.tasksJson !== undefined) setText(tasksJsonKey, options.tasksJson);
    const readFile = vi.fn((uri: Uri): Promise<IFileContent> => {
        const text = texts.get(uri.toString());
        if (text === undefined) return Promise.reject(new Error(`ENOENT ${uri.fsPath}`));
        return Promise.resolve({ value: new TextEncoder().encode(text) } as IFileContent);
    });
    // A `.diode` directory exists while its tasks.json does (or once it is created).
    const directories = new Set([...texts.keys()].map((key) => Uri.joinPath(Uri.parse(key), "..").toString()));
    const exists = vi.fn((uri: Uri) => Promise.resolve(directories.has(uri.toString())));
    const createFolder = vi.fn((uri: Uri) => {
        directories.add(uri.toString());
        return Promise.resolve();
    });
    const writeFile = vi.fn((uri: Uri, value: Uint8Array) => {
        setText(uri.toString(), new TextDecoder().decode(value));
        return Promise.resolve({});
    });
    const files = { readFile, writeFile, exists, createFolder } as unknown as IFileService;
    const configurationFile = options.workspace === undefined ? undefined : Uri.file(options.workspace.file);
    const workspace = {
        getWorkspace: () => ({
            id: folders.length === 0 ? null : "ws",
            folders,
            ...(configurationFile === undefined ? {} : { configuration: configurationFile }),
        }),
        getWorkspaceFolder: (uri: Uri) => findWorkspaceFolder(folders, uri) ?? null,
        getWorkbenchState: () =>
            configurationFile !== undefined ? "workspace" : folders.length === 0 ? "empty" : "folder",
    } as unknown as IWorkspaceContextService;
    let dirty: unknown[] = [];
    let activeEditor: {
        uri: Uri;
        primaryCursorLine: number;
        primaryCursorColumn: number;
        getSelectedTexts: () => string[];
    } | null = null;
    const saveAll = vi.fn(() => Promise.resolve());
    let opened: IFakeOpenedEditor | null = null;
    let openFails = false;
    const openUri = vi.fn((uri: Uri) => {
        // Failed to open — the previous editor stays active (as when a resource provider fails).
        if (!openFails) opened = { uri, goToPosition: vi.fn(), viewState: { revealRangeByType: vi.fn() } };
        return Promise.resolve();
    });
    let openModel: { isModified: boolean; revertToDisk: ReturnType<typeof vi.fn> } | null = null;
    const openDocuments = new Set<string>();
    const editors = {
        getActiveTabEditor: () => activeEditor,
        getActiveEditor: () => opened,
        collectDirty: () => dirty,
        saveAll,
        openUri,
        // A document opened by a test, otherwise the tasks.json model (if any).
        textFileModels: { get: (uri: Uri) => (openDocuments.has(uri.toString()) ? {} : openModel) },
    } as unknown as IEditorService;
    const confirm = vi.fn(() => Promise.resolve(true));
    const dialogs = { confirm } as unknown as DialogService;
    const notifications = new NotificationService();
    const picks: QuickPickOptions[] = [];
    const answers: (string | undefined)[] = [];
    const quickPick = vi.fn((opts: QuickPickOptions): Promise<QuickPickItem | undefined> => {
        picks.push(opts);
        const label = answers.shift();
        return Promise.resolve(label === undefined ? undefined : opts.items.find((item) => item.label === label));
    });
    const inputs: InputBoxOptions[] = [];
    const typed: (string | undefined)[] = [];
    const input = vi.fn((opts: InputBoxOptions): Promise<string | undefined> => {
        inputs.push(opts);
        return Promise.resolve(typed.shift());
    });
    const quickInput = { quickPick, input } as unknown as QuickInputService;
    const commands = new CommandRegistry();
    const state = new StateFileStore(undefined);
    const contextKeys = new ContextKeyService();
    const logger = createLoggerSpy();
    const logService = { createLogger: () => logger } as unknown as ILogService;
    const output = { showChannel: vi.fn<(id: string) => void>() };
    const editorTerminals = new FakeEditorTerminals(terminals);
    const markers = new MarkerService();
    const service = new TaskService(
        terminals,
        views.service,
        () => "/bin/bash",
        configuration,
        workspace,
        files,
        editors,
        dialogs,
        notifications,
        quickInput,
        contextKeys,
        logService,
        output as unknown as OutputService,
        editorTerminals,
        markers,
        new ProblemMatcherRegistry(),
        new ConfigurationResolverService(configuration, workspace, editors, commands, quickInput, state),
    );
    const progress = new ProgressService({ delayMs: 0 });
    const matcherProblems: string[] = [];
    const registerMatchers = (extensions: readonly IContributingExtension[]): void => {
        service.registerProblemMatchers(extensions, (extension, message) =>
            matcherProblems.push(`${extension.id}: ${message}`),
        );
    };
    if (options.matcherExtensions !== null) registerMatchers(options.matcherExtensions ?? []);
    const services = new Map<Token<unknown>, unknown>([
        [TaskServiceDIToken, service],
        [QuickInputServiceDIToken, quickInput],
        [IConfigurationServiceDIToken, configuration],
        [IFileServiceDIToken, files],
        [EditorServiceDIToken, editors],
        [NotificationServiceDIToken, notifications],
        [IWorkspaceContextServiceDIToken, workspace],
        [ProgressServiceDIToken, progress],
    ]);
    return {
        /** For the actions of `taskActions.ts`. */
        accessor: { get: (token: Token<unknown>) => services.get(token) } as unknown as ServiceAccessor,
        matcherProblems,
        registerMatchers,
        output,
        progress,
        markers,
        views,
        terminals,
        sessions,
        factoryCalls,
        configuration,
        readFile,
        writeFile,
        createFolder,
        files,
        workspace,
        editors,
        openUri,
        opened: (): IFakeOpenedEditor | null => opened,
        setOpenFails: (fails: boolean): void => {
            openFails = fails;
        },
        tasksJson: (): string | undefined => texts.get(tasksJsonKey),
        fileText: (path: string): string | undefined => texts.get(Uri.file(path).toString()),
        setFileText: (path: string, text: string): void => {
            setText(Uri.file(path).toString(), text);
        },
        openTasksJsonModel: (isModified: boolean) => {
            openModel = { isModified, revertToDisk: vi.fn() };
            return openModel;
        },
        saveAll,
        openDocument: (path: string): void => {
            openDocuments.add(Uri.file(path).toString());
        },
        confirm,
        notifications,
        picks,
        quickInput,
        quickPick,
        inputs,
        commands,
        state,
        /** Answers of the input boxes in order; `undefined` — Escape. */
        answerInputs: (...values: (string | undefined)[]): void => {
            typed.push(...values);
        },
        contextKeys,
        logger,
        service,
        /** In order of display: an item label or `undefined` (Escape). */
        answerPicks: (...labels: (string | undefined)[]): void => {
            answers.push(...labels);
        },
        setTasksJson: (text: string): void => {
            setText(tasksJsonKey, text);
        },
        setDirty: (items: unknown[]): void => {
            dirty = items;
        },
        setActiveEditor: (path: string | null, line = 0): void => {
            activeEditor =
                path === null
                    ? null
                    : {
                          uri: path.includes(":") ? Uri.parse(path) : Uri.file(path),
                          primaryCursorLine: line,
                          primaryCursorColumn: 0,
                          getSelectedTexts: () => [""],
                      };
        },
        lastPickLabels: (): string[] => (picks.at(-1)?.items ?? []).map((item) => item.label),
        dispose: (): void => {
            service.dispose();
            progress.dispose();
            terminals.dispose();
        },
    };
}

export function tasksJsonOf(tasks: readonly Record<string, unknown>[], indent?: number): string {
    return JSON.stringify({ version: "2.0.0", tasks }, undefined, indent);
}
