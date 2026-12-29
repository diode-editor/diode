import * as path from "node:path";

import { Emitter, type Event } from "../../../../base/common/event.ts";
import { Disposable, type IDisposable } from "../../../../base/common/lifecycle.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import {
    type ContextKeyService,
    ContextKeyServiceDIToken,
} from "../../../../platform/contextkey/common/contextKeyService.ts";
import { type IFileService, IFileServiceDIToken } from "../../../../platform/files/common/files.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";
import type { ILogService } from "../../../../platform/log/common/iLogService.ts";
import { ILogServiceDIToken } from "../../../../platform/log/common/iLogServiceDIToken.ts";
import { type MarkerService, MarkerServiceDIToken } from "../../../../platform/markers/common/markerService.ts";
import type {
    IWorkspaceContextService,
    IWorkspaceFolder,
} from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { workspaceConfigFilePath } from "../../../../platform/workspace/common/workspaceConfigFolder.ts";
import {
    createTaskIdentifier,
    type IKeyedTaskIdentifier,
    type ITaskDefinitionSchema,
    type ITaskIdentifier,
} from "../../../api/common/taskIdentity.ts";
import {
    type QuickInputService,
    QuickInputServiceDIToken,
} from "../../../browser/parts/quickinput/quickInputService.ts";
import { type ViewsService, ViewsServiceDIToken } from "../../../browser/parts/views/viewsService.ts";
import type { QuickPickItem } from "../../../common/quickPickItem.ts";
import { ConfigurationResolverServiceDIToken } from "../../../services/configurationResolver/browser/configurationResolverService.ts";
import type {
    IConfigurationResolverService,
    VariableAnswer,
    VariableAnswers,
} from "../../../services/configurationResolver/common/configurationResolver.ts";
import { type DialogService, DialogServiceDIToken } from "../../../services/dialogs/browser/dialogService.ts";
import { EditorServiceDIToken, type IEditorService } from "../../../services/editor/common/editorService.ts";
import {
    type NotificationService,
    NotificationServiceDIToken,
} from "../../../services/notification/browser/notificationService.ts";
import { OUTPUT_VIEW_ID } from "../../../services/output/common/output.ts";
import { type OutputService, OutputServiceDIToken } from "../../../services/output/common/outputService.ts";
import { TerminalEditorServiceDIToken } from "../../terminal/browser/terminalEditorService.ts";
import { type TerminalService, TerminalServiceDIToken } from "../../terminal/browser/terminalService.ts";
import { type DefaultShellResolver, DefaultShellResolverDIToken } from "../../terminal/common/defaultShell.ts";
import type { IExtensionPtyTerminals } from "../../terminal/common/extensionPtyTerminals.ts";
import {
    type ExtensionProblemReporter,
    type IContributingExtension,
    type ProblemMatcherRegistry,
    ProblemMatcherRegistryDIToken,
} from "../common/problemMatcherRegistry.ts";
import {
    createCustomizedTask,
    currentTaskPlatform,
    parseTasksJson,
    type TaskPlatform,
} from "../common/taskConfiguration.ts";
import {
    compareTasks,
    type ConfiguredTaskSource,
    folderTaskSource,
    getMapKey,
    type IConfiguringTask,
    isSameFolder,
    type ITask,
    type ITaskDependency,
    taskMatches,
    type TaskSource,
    workspaceFileTaskSource,
} from "../common/tasks.ts";

import { TaskTreeRun } from "./taskTreeRun.ts";
import {
    type ITaskEditorTerminals,
    type ITaskEvent,
    type ITaskExecuteResult,
    type ITaskRunContext,
    type ITaskSummary,
    TerminalTaskSystem,
    variableSourcesOf,
} from "./terminalTaskSystem.ts";

export type { ITaskEvent, ITaskSummary } from "./terminalTaskSystem.ts";

/** The core survives a provider failure or empty answer: the provider just has no tasks. */
export interface ITaskProvider {
    provideTasks(): Promise<readonly ITask[]>;
}

export interface ITaskFilter {
    readonly type?: string;
}

export interface ITaskQuickPickEntry extends QuickPickItem {
    readonly task?: ITask;
    readonly id?: string;
}

/** Upstream's `raceTimeout(…, 5000)`. */
export const TASK_PROVIDER_TIMEOUT_MS = 5000;

export const TASKS_JSON_PATH = workspaceConfigFilePath("tasks.json");

export const TaskServiceDIToken = token<TaskService>("TaskService");

const TASKS_LOG_CHANNEL = "tasks";

export interface IWorkspaceTaskConfiguration {
    readonly tasks: readonly ITask[];
    readonly configuring: readonly IConfiguringTask[];
}

/** What one file (a folder's tasks.json or the workspace file) gives. */
interface ITaskFileConfiguration extends IWorkspaceTaskConfiguration {
    /** The `inputs` section next to the tasks, if it is an array. */
    readonly inputs: readonly unknown[] | undefined;
    /** Errors that were not reported yet. */
    readonly hasNewErrors: boolean;
}

/**
 * The variables of one run of a task with its dependencies: each is resolved once. By the folder of the variables and
 * the file of the inputs, which mean different things for the tasks of different folders.
 */
type TaskRunAnswers = Map<string, VariableAnswers>;

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** The file to read the tasks from and to edit them in. */
export function taskFileOf(source: ConfiguredTaskSource): Uri {
    return source.kind === "workspaceFile" ? source.file : tasksJsonUri(source.folder);
}

export function tasksJsonUri(folder: IWorkspaceFolder): Uri {
    return Uri.joinPath(folder.uri, TASKS_JSON_PATH);
}

/** Installs the extension host bridge; `undefined` means providers of all types. */
export type TaskProviderActivator = (type: string | undefined) => Promise<void>;

async function raceTimeout<T>(promise: Promise<T>, ms: number, onTimeout: () => void): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<undefined>((resolve) => {
        timer = setTimeout(() => {
            onTimeout();
            resolve(undefined);
        }, ms);
    });
    try {
        return await Promise.race([promise, timeout]);
    } finally {
        clearTimeout(timer);
    }
}

export class TaskService extends Disposable {
    public static dependencies = [
        TerminalServiceDIToken,
        ViewsServiceDIToken,
        DefaultShellResolverDIToken,
        IConfigurationServiceDIToken,
        IWorkspaceContextServiceDIToken,
        IFileServiceDIToken,
        EditorServiceDIToken,
        DialogServiceDIToken,
        NotificationServiceDIToken,
        QuickInputServiceDIToken,
        ContextKeyServiceDIToken,
        ILogServiceDIToken,
        OutputServiceDIToken,
        TerminalEditorServiceDIToken,
        MarkerServiceDIToken,
        ProblemMatcherRegistryDIToken,
        ConfigurationResolverServiceDIToken,
    ] as const;

    private readonly system: TerminalTaskSystem;
    private readonly logger: ILogger;
    /** Keyed by provider: a type may have several. */
    private readonly providers = new Map<ITaskProvider, string>();
    private readonly definitions = new Map<string, ITaskDefinitionSchema>();
    // Stryker disable next-line ArrowFunction: equivalent: the timeout race awaits undefined and an empty promise alike
    private activator: TaskProviderActivator = () => Promise.resolve();
    /** By file: its text and the known types whose problems were already logged. */
    private readonly reportedFiles = new Map<string, string>();
    private readonly reportedUnmatched = new Set<string>();
    private readonly platform: TaskPlatform = currentTaskPlatform();
    /** What {@link rerun} runs. */
    private lastRun: { readonly task: ITask; readonly answers: TaskRunAnswers } | undefined;

    public readonly onDidStateChange: Event<ITaskEvent>;
    private readonly onDidChangeDefinitionsEmitter = this.register(new Emitter<void>());

    public constructor(
        terminalService: TerminalService,
        private readonly views: ViewsService,
        defaultShell: DefaultShellResolver,
        private readonly configuration: IConfigurationService,
        private readonly workspace: IWorkspaceContextService,
        private readonly files: IFileService,
        private readonly editors: IEditorService,
        private readonly dialogs: DialogService,
        private readonly notifications: NotificationService,
        private readonly quickInput: QuickInputService,
        private readonly contextKeys: ContextKeyService,
        logService: ILogService,
        private readonly output: OutputService,
        editorTerminals: ITaskEditorTerminals,
        markers: MarkerService,
        private readonly problemMatchers: ProblemMatcherRegistry,
        private readonly resolver: IConfigurationResolverService,
    ) {
        super();
        // Stryker disable next-line StringLiteral,ObjectLiteral: log channel name and label are wiring; the e2e tasks scenario sees "Tasks"
        this.logger = logService.createLogger(TASKS_LOG_CHANNEL, { label: "Tasks" });
        this.system = this.register(
            new TerminalTaskSystem(terminalService, views, defaultShell, editorTerminals, {
                markers,
                // Upstream's open models: a document open in an editor.
                isOpen: (resource) => editors.textFileModels.get(Uri.parse(resource)) !== null,
                files,
                warn: (message) => {
                    this.logger.warn(message);
                },
                resolveMatcher: (name) => this.problemMatchers.resolve(name),
            }),
        );
        // Upstream's node extension host calls `registerSupportedExecutions(true, true, true)` at startup; extensions
        // gate their `taskDefinitions` on these keys (`"when": "shellExecutionSupported"` of hardhat-solidity).
        this.contextKeys.set("shellExecutionSupported", true);
        this.contextKeys.set("processExecutionSupported", true);
        this.contextKeys.set("customExecutionSupported", true);
        this.onDidStateChange = this.system.onDidStateChange;
        this.register(
            this.onDidStateChange((event) => {
                if (this.configuration.get("task.verboseLogging")) this.logger.info(`Task Event kind: ${event.kind}`);
            }),
        );
        // On the transition itself rather than polling on the next keypress: when clauses see the key immediately.
        this.register(
            this.onDidStateChange(() => {
                this.contextKeys.set("taskRunning", this.system.getActiveTasks().length > 0);
            }),
        );
    }

    public registerTaskProvider(provider: ITaskProvider, type: string): IDisposable {
        this.providers.set(provider, type);
        return {
            dispose: () => {
                this.providers.delete(provider);
            },
        };
    }

    /** A repeated type: the last one wins. */
    public registerTaskDefinitions(definitions: readonly ITaskDefinitionSchema[]): void {
        for (const definition of definitions) this.definitions.set(definition.taskType, definition);
        this.onDidChangeDefinitionsEmitter.fire();
    }

    public readonly onDidChangeDefinitions = this.onDidChangeDefinitionsEmitter.event;

    /**
     * `contributes.problemPatterns`/`problemMatchers` of the window's extensions. Until then tasks.json is not
     * parsed and no task runs: a contributed matcher is not lost as unresolved.
     */
    public registerProblemMatchers(
        extensions: readonly IContributingExtension[],
        report: ExtensionProblemReporter,
    ): void {
        this.problemMatchers.registerExtensions(extensions, report);
    }

    /** Ignores `when`. */
    public taskDefinitionTypes(): string[] {
        return [...this.definitions.keys()];
    }

    public getTaskDefinition(type: string): ITaskDefinitionSchema | undefined {
        return this.definitions.get(type);
    }

    public setProviderActivator(activator: TaskProviderActivator): IDisposable {
        this.activator = activator;
        return {
            dispose: () => {
                // Stryker disable next-line ArrowFunction: equivalent: see the activator field
                if (this.activator === activator) this.activator = () => Promise.resolve();
            },
        };
    }

    public setCustomExecutionTerminals(terminals: IExtensionPtyTerminals): IDisposable {
        this.system.setCustomExecutionTerminals(terminals);
        return {
            dispose: () => {
                this.system.setCustomExecutionTerminals(undefined);
            },
        };
    }

    /** Second level of the Run Task picker: types whose `when` holds; none with `task.autoDetect: off`. */
    public taskTypes(): string[] {
        if (!this.isProvideTasksEnabled()) return [];
        return [...this.definitions.values()]
            .filter((definition) => this.isTaskTypeEnabled(definition))
            .map((definition) => definition.taskType);
    }

    /** Of every folder and of the workspace file; reread on every request. */
    public async getWorkspaceTasks(): Promise<readonly ITask[]> {
        return (await this.getWorkspaceConfiguration()).tasks;
    }

    public async getWorkspaceConfiguration(): Promise<IWorkspaceTaskConfiguration> {
        const files = await this.readTaskFiles(this.taskSources());
        return {
            tasks: files.flatMap(({ tasks }) => tasks),
            configuring: files.flatMap(({ configuring }) => configuring),
        };
    }

    /** The folders' files in the workspace's order, then the workspace file. */
    private taskSources(): ConfiguredTaskSource[] {
        const { folders, configuration } = this.workspace.getWorkspace();
        const sources: ConfiguredTaskSource[] = folders.map(folderTaskSource);
        if (configuration !== undefined) sources.push(workspaceFileTaskSource(configuration));
        return sources;
    }

    /** A broken file does not hide the tasks of the others. */
    private async readTaskFiles(sources: readonly ConfiguredTaskSource[]): Promise<ITaskFileConfiguration[]> {
        const files = await Promise.all(sources.map((source) => this.readTaskFile(source)));
        // Errors (not warnings) also get a toast (upstream's `_showOutput`), one for all files.
        if (files.some(({ hasNewErrors }) => hasNewErrors)) this.promptToShowOutput();
        return files;
    }

    private async readTaskFile(source: ConfiguredTaskSource): Promise<ITaskFileConfiguration> {
        const uri = taskFileOf(source);
        let text: string;
        try {
            const content = await this.files.readFile(uri);
            text = new TextDecoder().decode(content.value);
        } catch {
            return { tasks: [], configuring: [], inputs: undefined, hasNewErrors: false };
        }
        // A matcher of tasks.json may refer to a contributed pattern or base (upstream's `_computeWorkspaceFolderTasks`).
        await this.problemMatchers.onReady();
        const { tasks, configuring, problems, inputs } = parseTasksJson(
            text,
            source,
            this.platform,
            (type) => this.definitions.get(type),
            this.problemMatchers,
            source.folder !== undefined && this.isWorkspace() ? `${source.folder.uri.fsPath}|` : "",
        );
        // A provider type may have appeared since the last read; report again then.
        const reportKey = JSON.stringify([text, this.taskDefinitionTypes()]);
        const isNew = reportKey !== this.reportedFiles.get(uri.toString());
        if (isNew) {
            this.reportedFiles.set(uri.toString(), reportKey);
            for (const problem of problems) this.logger.warn(problem);
        }
        return {
            tasks,
            configuring,
            inputs,
            hasNewErrors: isNew && problems.some((problem) => problem.startsWith("Error:")),
        };
    }

    /** Upstream's `needsFolderQualification`: a `.code-workspace` window, also of one folder. */
    private isWorkspace(): boolean {
        return this.workspace.getWorkbenchState() === "workspace";
    }

    /** With a filter, only tasks of that type's providers; each is awaited at most {@link TASK_PROVIDER_TIMEOUT_MS}. */
    public async tasks(filter: ITaskFilter = {}): Promise<ITask[]> {
        const all = await this.groupedTasks(filter.type);
        return filter.type === undefined
            ? all
            : all.filter((task) => task.source.kind === "extension" && task.type === filter.type);
    }

    /**
     * Run Task looks up the task for its argument among these. A customized provider
     * task arrives merged with its entry; an entry without a task is logged as an error
     * (the provider's `resolveTask` is not asked).
     */
    public async groupedTasks(type?: string): Promise<ITask[]> {
        const [workspace, contributed] = await Promise.all([
            this.getWorkspaceConfiguration(),
            this.contributedTasks(type),
        ]);
        // The last of the same entries of one file counts.
        const entries = [
            ...new Map(
                workspace.configuring.map((entry) => [
                    JSON.stringify([taskFileOf(entry.config.source).toString(), entry.configures._key]),
                    entry,
                ]),
            ).values(),
        ];
        const unused = new Set(entries);
        const merged = contributed.flatMap((task) => {
            const own = entries.filter((entry) => this.customizes(entry, task));
            for (const entry of own) unused.delete(entry);
            return own.length === 0 ? [task] : own.map((entry) => createCustomizedTask(task, entry));
        });
        for (const unmatched of unused) {
            if (type === undefined || unmatched.type === type) this.reportUnmatched(unmatched);
        }
        return [...workspace.tasks, ...merged];
    }

    /**
     * By definition key, not by id: the extension itself sets the id of a `CustomExecution` task. An entry customizes
     * the tasks of its folder and those of no folder; one of the workspace file, as upstream, the first folder's.
     */
    private customizes(entry: IConfiguringTask, task: ITask): boolean {
        if (entry.configures._key !== task.definition._key) return false;
        const { folder } = task.source;
        return folder === undefined || isSameFolder(folder, entry.config.source.folder ?? this.firstFolder());
    }

    public async resolveConfiguringTask(configuring: IConfiguringTask): Promise<ITask | undefined> {
        return (await this.groupedTasks(configuring.type)).find(
            // Only the task from this entry carries its place (configured tasks sit at other indexes).
            ({ config }) =>
                config?.index === configuring.config.index &&
                taskFileOf(config.source).toString() === taskFileOf(configuring.config.source).toString(),
        );
    }

    private reportUnmatched(configuring: IConfiguringTask): void {
        const element = JSON.stringify(configuring.element, undefined, 4);
        const key = JSON.stringify([configuring._id, element]);
        if (this.reportedUnmatched.has(key)) return;
        this.reportedUnmatched.add(key);
        // With `task.autoDetect: off` the type has no tasks at all (upstream text).
        this.logger.warn(
            this.isProvideTasksEnabled()
                ? `Error: The ${configuring.type} task detection didn't contribute a task for the following configuration:\n${element}\nThe task will be ignored.`
                : `Warning: ${configuring.type} tasks are unavailable in the current environment.`,
        );
    }

    public getActiveTasks(): readonly ITask[] {
        return this.system.getActiveTasks();
    }

    /** The running tasks at work now: a background one only inside a cycle of its problem matcher. */
    public getBusyTasks(): readonly ITask[] {
        return this.system.getBusyTasks();
    }

    public async getTaskById(id: string): Promise<ITask | undefined> {
        return (await this.tasks()).find((task) => task._id === id);
    }

    private async contributedTasks(type: string | undefined): Promise<ITask[]> {
        await this.activateProviders(type);
        if (!this.isProvideTasksEnabled()) return [];
        const sets = await Promise.all(
            [...this.providers]
                .filter(([, providerType]) => type === undefined || type === providerType)
                .filter(([, providerType]) => {
                    const definition = this.definitions.get(providerType);
                    return definition === undefined || this.isTaskTypeEnabled(definition);
                })
                .map(([provider, providerType]) => this.provideTasks(provider, providerType)),
        );
        return sets.flat();
    }

    private async provideTasks(provider: ITaskProvider, type: string): Promise<readonly ITask[]> {
        try {
            const tasks = await raceTimeout(provider.provideTasks(), TASK_PROVIDER_TIMEOUT_MS, () => {
                this.logger.warn(`Timed out waiting for the task provider for "${type}" tasks.`);
            });
            for (const task of tasks ?? []) {
                if (task.type !== type) {
                    this.logger.warn(
                        `The task provider for "${type}" tasks unexpectedly provided a task of type "${task.type}".`,
                    );
                    break;
                }
            }
            return tasks ?? [];
        } catch (error) {
            this.logger.warn(`Error: ${messageOf(error)}`);
            return [];
        }
    }

    private async activateProviders(type: string | undefined): Promise<void> {
        await raceTimeout(this.activator(type), TASK_PROVIDER_TIMEOUT_MS, () => {
            this.logger.warn("Timed out activating extensions for task providers");
        });
    }

    private isProvideTasksEnabled(): boolean {
        return this.configuration.get("task.autoDetect") === "on";
    }

    private isTaskTypeEnabled(definition: ITaskDefinitionSchema): boolean {
        return definition.when === undefined || this.contextKeys.evaluate(definition.when);
    }

    /**
     * An already running task follows its `instancePolicy`. A refusal is shown to the user and logged;
     * the promise rejects. `undefined` is an entry of tasks.json whose provider did not give the task (the log
     * names it): only a message, as upstream.
     */
    public async run(task: ITask | undefined): Promise<ITaskSummary | undefined> {
        if (task === undefined) {
            this.notifications.show({
                severity: "info",
                message: "Task to execute is undefined",
                modal: false,
                items: [],
            });
            return undefined;
        }
        try {
            await this.saveBeforeRun();
            // A task run before the extensions' matchers are registered waits for them (upstream's `_executeTask`).
            await this.problemMatchers.onReady();
            const result = await this.runTree(task, new Map());
            // A cancelled input or command cancels the run.
            return result && (await this.handleExecuteResult(result));
        } catch (error) {
            this.handleError(error);
            throw error;
        }
    }

    /** Editors are always saved, as upstream; with nothing to rerun, open Run Task. */
    public async rerun(openRunTask: () => Promise<void>): Promise<void> {
        await this.editors.saveAll();
        // A running task always leaves a "last" one; without it nothing is running.
        if (this.lastRun === undefined) {
            await openRunTask();
            return;
        }
        const { task, answers } = this.lastRun;
        try {
            const result = await this.runTree(
                task,
                task.runOptions.reevaluateOnRerun ? new Map<string, VariableAnswers>() : answers,
            );
            // The end is not awaited; a dependency may still fail to start.
            result?.promise.catch((error: unknown) => {
                this.handleError(error);
            });
            if (result?.kind === "active") this.handleInstancePolicy(result.task);
        } catch (error) {
            this.handleError(error);
        }
    }

    /** `undefined` — the user cancelled an input of the task itself. */
    private async runTree(task: ITask, answers: TaskRunAnswers): Promise<ITaskExecuteResult | undefined> {
        const run = new TaskTreeRun(this.system, {
            resolveDependency: (dependency) => this.resolveDependency(dependency),
            // A running task asks for no inputs: its instancePolicy decides (upstream checks before acquiring input).
            contextOf: (candidate) =>
                this.system.isActive(candidate)
                    ? Promise.resolve(this.contextWith(candidate, new Map()))
                    : this.acquireInput(candidate, answers),
            report: (message) => {
                this.logger.error(message);
                this.showOutput();
            },
        });
        const result = await run.start(task);
        if (result?.kind === "started") this.lastRun = { task, answers };
        return result;
    }

    /**
     * Upstream's resolver: first the entries of the file the dependency is written in, without waking the providers;
     * then the providers' tasks of its folder. One of no folder may be referenced from anywhere, as by `preLaunchTask`.
     */
    private async resolveDependency({ source, task }: ITaskDependency): Promise<ITask | undefined> {
        const key = this.taskIdentifierOf(task);
        if (key === undefined) return undefined;
        const [{ tasks, configuring }] = await this.readTaskFiles([source]);
        const own = this.findTask(tasks, key);
        if (own !== undefined) return own;
        const entry = configuring.find((candidate) =>
            typeof key === "string" ? candidate._label === key : candidate.configures._key === key._key,
        );
        if (entry !== undefined) return this.resolveConfiguringTask(entry);
        const contributed = await this.contributedTasks(typeof key === "string" ? undefined : key.type);
        return this.findTask(
            contributed.filter(({ source: { folder } }) => folder === undefined || isSameFolder(folder, source.folder)),
            key,
        );
    }

    /** A tasks.json task is rerun in its current form: the file may have been edited. */
    public async restart(task: ITask): Promise<void> {
        if (this.system.isWaiting(task)) {
            this.notifications.show({
                severity: "warn",
                message: `Failed to terminate and restart task ${task.name}`,
                modal: false,
                items: [],
            });
            return;
        }
        // The terminal always closes: we have no termination refusal like upstream's process-not-found case.
        await this.system.terminate(task);
        const updated = (await this.getWorkspaceTasks()).find(({ _id }) => _id === task._id);
        // The task end is not awaited: the restart is done once the task runs again.
        void this.run(updated ?? task).catch(() => undefined);
    }

    public terminate(task: ITask): Promise<boolean> {
        return this.system.terminate(task);
    }

    public terminateAll(): Promise<void> {
        return this.system.terminateAll();
    }

    public revealTask(task: ITask): boolean {
        return this.system.revealTask(task);
    }

    /** The command argument is a label string or a task definition. */
    public taskIdentifierOf(arg: unknown): string | IKeyedTaskIdentifier | undefined {
        if (typeof arg === "string") return arg;
        if (typeof arg !== "object" || arg === null || typeof (arg as { type?: unknown }).type !== "string") {
            return undefined;
        }
        const identifier = arg as ITaskIdentifier;
        return createTaskIdentifier(identifier, this.definitions.get(identifier.type), (message) => {
            this.logger.warn(message);
        });
    }

    public findTask(tasks: readonly ITask[], identifier: string | IKeyedTaskIdentifier): ITask | undefined {
        return tasks.find((task) => taskMatches(task, identifier));
    }

    /**
     * With a single entry and `task.quickOpen.skip`, no picker is shown; when empty, `defaultEntry`;
     * `additional` goes last when there is more than one entry. `undefined` means cancel.
     */
    public async pickTask(
        tasks: readonly ITask[],
        placeholder: string,
        defaultEntry: ITaskQuickPickEntry,
        additional?: ITaskQuickPickEntry,
    ): Promise<ITaskQuickPickEntry | undefined> {
        const entries: ITaskQuickPickEntry[] = this.taskEntries([...tasks].sort(compareTasks));
        if (entries.length === 1 && this.configuration.get("task.quickOpen.skip")) return entries[0];
        if (entries.length === 0) entries.push(defaultEntry);
        else if (entries.length > 1 && additional !== undefined) entries.push(additional);
        return (await this.quickInput.quickPick({ placeholder, items: entries })) as ITaskQuickPickEntry | undefined;
    }

    /** Tasks sharing an id get numbers " (1)", " (2)", as upstream. */
    public taskEntries(tasks: readonly ITask[]): ITaskQuickPickEntry[] {
        const counts = new Map<string, number>();
        for (const task of tasks) counts.set(task._id, (counts.get(task._id) ?? 0) + 1);
        const numbers = new Map<string, number>();
        return tasks.map((task) => {
            const base = this.taskEntryBase(task);
            if (counts.get(task._id) === 1) return { ...base, task };
            const n = (numbers.get(task._id) ?? 0) + 1;
            numbers.set(task._id, n);
            return { ...base, label: `${base.label} (${String(n)})`, task };
        });
    }

    public taskEntryBase(task: ITask): QuickPickItem {
        return this.entryBase(task._label, task.config?.source ?? task.source, task.detail);
    }

    public configuringEntryBase({ _label, config, customization }: IConfiguringTask): QuickPickItem {
        return this.entryBase(_label, config.source, customization.detail);
    }

    /** The picker has no second line, so `detail` goes into the description, after the task's place. */
    private entryBase(label: string, source: TaskSource, detail: string | undefined): QuickPickItem {
        const parts = [
            this.placeOf(source),
            this.configuration.get("task.quickOpen.detail") ? detail : undefined,
        ].filter((part) => part !== undefined);
        return { label, ...(parts.length > 0 ? { description: parts.join(" • ") } : {}) };
    }

    /** Upstream's `getTaskDescription`: the workspace file, or the folder in a `.code-workspace` window. */
    private placeOf(source: TaskSource): string | undefined {
        if (source.kind === "workspaceFile") return path.basename(source.file.fsPath);
        return this.isWorkspace() ? source.folder?.name : undefined;
    }

    /** A single task or a single group reveals its terminal directly, otherwise a picker. */
    public async showRunningTasks(): Promise<void> {
        const active = this.getActiveTasks();
        const group = active.at(0)?.command.presentation.group;
        if (
            active.length === 1 ||
            // Stryker disable next-line EqualityOperator,ConditionalExpression: equivalent: no tasks means no group (`>= 0` or no check act the same)
            (active.length > 0 && group !== undefined && active.every((t) => t.command.presentation.group === group))
        ) {
            this.revealTask(active[0]);
            return;
        }
        const entry = await this.pickTask(active, "Select the task to show its output", {
            label: "No task is running",
        });
        if (entry?.task !== undefined) this.revealTask(entry.task);
    }

    private async handleExecuteResult(result: ITaskExecuteResult): Promise<ITaskSummary | undefined> {
        if (result.kind === "active") {
            this.handleInstancePolicy(result.task);
        }
        return result.promise;
    }

    private handleInstancePolicy(task: ITask): void {
        // Stryker disable next-line ConditionalExpression: equivalent: revealing a visible task changes nothing; the check is as upstream
        if (!this.system.isTaskVisible(task)) this.system.revealTask(task);
        switch (task.runOptions.instancePolicy) {
            case "terminateNewest":
            case "terminateOldest":
                void this.restart(task);
                return;
            // Stryker disable next-line ConditionalExpression,StringLiteral: equivalent: without this case the switch does nothing too; it is for the reader
            case "silent":
                return;
            case "warn":
                this.notifications.show({
                    severity: "warn",
                    message: "The instance limit for this task has been reached.",
                    modal: false,
                    items: [],
                });
                return;
            case "prompt":
                this.promptInstanceToTerminate(task).catch((error: unknown) => {
                    this.handleError(error);
                });
                return;
        }
    }

    private async promptInstanceToTerminate(task: ITask): Promise<void> {
        const instances = this.getActiveTasks().filter((t) => getMapKey(t) === getMapKey(task));
        // Stryker disable ObjectLiteral,StringLiteral: the "empty" entry (upstream text) is unreachable:
        // the running task itself is always among the instances.
        const entry = await this.pickTask(instances, "Select an instance to terminate", {
            label: "No instance is currently running",
        });
        // Stryker restore ObjectLiteral,StringLiteral
        if (entry?.task !== undefined) await this.restart(entry.task);
    }

    private async saveBeforeRun(): Promise<void> {
        const mode = this.configuration.get("task.saveBeforeRun");
        if (mode === "never") return;
        if (mode === "prompt" && this.editors.collectDirty().length > 0) {
            const confirmed = await this.dialogs.confirm({
                title: "Save all editors?",
                message: "Do you want to save all editors before running the task?",
                confirmLabel: "Save",
                cancelLabel: "Don't Save",
                defaultButton: "confirm",
            });
            if (!confirmed) return;
        }
        await this.editors.saveAll();
    }

    /**
     * Upstream's `_acquireInput`: the task's commands and inputs are asked for (each once per run) before it starts,
     * along with all its other variables; `undefined` — the user cancelled.
     */
    private async acquireInput(task: ITask, answers: TaskRunAnswers): Promise<ITaskRunContext | undefined> {
        const folder = this.variablesFolder(task);
        // Of the file the task is written in; a provider task takes those of its folder.
        const inputsFolder = task.config === undefined ? folder : task.config.source.folder;
        const answersKey = JSON.stringify([folder?.uri.toString(), inputsFolder?.uri.toString()]);
        const known = answers.get(answersKey) ?? new Map<string, Promise<VariableAnswer>>();
        answers.set(answersKey, known);
        const values = await this.resolver.resolveWithInteraction(
            folder,
            variableSourcesOf(task, this.runFolder(task)),
            "tasks",
            undefined,
            () => this.inputsOf(inputsFolder),
            known,
        );
        return values === undefined ? undefined : this.contextWith(task, values);
    }

    private async inputsOf(folder: IWorkspaceFolder | undefined): Promise<readonly unknown[] | undefined> {
        const own = this.taskSources().filter((candidate) => isSameFolder(candidate.folder, folder));
        return (await this.readTaskFiles(own)).at(0)?.inputs;
    }

    /**
     * The folder of `${workspaceFolder}`. A task of the whole workspace has none among several: the variable must name
     * the folder. A global one takes the first, as upstream.
     */
    private variablesFolder({ source }: ITask): IWorkspaceFolder | undefined {
        if (source.folder !== undefined) return source.folder;
        const isUnambiguous = source.scope === "global" || this.workspace.getWorkspace().folders.length === 1;
        return isUnambiguous ? this.firstFolder() : undefined;
    }

    private contextWith(task: ITask, values: ReadonlyMap<string, string>): ITaskRunContext {
        const folder = this.variablesFolder(task);
        return {
            platform: this.platform,
            folder: this.runFolder(task),
            qualifyFolder: this.isWorkspace(),
            resolve: (value) => this.resolver.resolveWithValues(folder, value, values),
        };
    }

    /** A task of no folder runs in the first one. */
    private runFolder(task: ITask): IWorkspaceFolder | undefined {
        return task.source.folder ?? this.firstFolder();
    }

    private firstFolder(): IWorkspaceFolder | undefined {
        return this.workspace.getWorkspace().folders.at(0);
    }

    private handleError(error: unknown): void {
        const message = messageOf(error);
        this.logger.error(message);
        this.notifications.show({ severity: "error", message, modal: false, items: [] });
    }

    private promptToShowOutput(): void {
        void this.notifications
            .show({
                severity: "warn",
                message: "There are task errors. See the output for details.",
                modal: false,
                items: ["Show Output"],
            })
            .answered.then((index) => {
                if (index !== 0) return;
                this.showOutput();
            });
    }

    private showOutput(): void {
        this.views.openView(OUTPUT_VIEW_ID, false, false);
        this.output.showChannel(TASKS_LOG_CHANNEL);
    }
}
