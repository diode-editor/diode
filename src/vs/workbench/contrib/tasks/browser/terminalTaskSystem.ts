// Task event order matches upstream: Start → Active → ProcessStarted → … →
// ProcessEnded → Inactive → End (plus Terminated if the terminal was closed).
// A background task has no Active of its own: Active and Inactive are the begin and the end of the cycles its
// problem matchers see in the output; with `activeOnStart` the first Active precedes Start.

import * as paths from "node:path";

import { RunOnceScheduler } from "../../../../base/common/async.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { combinedDisposable, Disposable, type IDisposable, toDisposable } from "../../../../base/common/lifecycle.ts";
import { MarkerSeverity } from "../../../../platform/markers/common/iMarker.ts";
import { formatMessageForTerminal } from "../../../../platform/terminal/common/terminalStrings.ts";
import type { IWorkspaceFolder } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import type { ViewsService } from "../../../browser/parts/views/viewsService.ts";
import { PROBLEMS_VIEW_ID } from "../../markers/browser/problemsComponent.ts";
import type { TerminalEditorService } from "../../terminal/browser/terminalEditorService.ts";
import {
    type ITerminalCreateOptions,
    type ITerminalInstance,
    TERMINAL_VIEW_ID,
    type TerminalExitReason,
    type TerminalService,
    type TerminalWaitOnExit,
} from "../../terminal/browser/terminalService.ts";
import type { DefaultShellResolver } from "../../terminal/common/defaultShell.ts";
import type { IExtensionPtyTerminals } from "../../terminal/common/extensionPtyTerminals.ts";
import {
    type IProblemCollectorHost,
    StartStopProblemCollector,
    WatchingProblemCollector,
} from "../common/problemCollectors.ts";
import type { IProblemMatcher, ISearchFileLocationArgs } from "../common/problemMatcher.ts";
import type { TaskPlatform } from "../common/taskConfiguration.ts";
import {
    type CommandString,
    getMapKey,
    type IPresentationOptions,
    isCompositeTask,
    type IShellConfiguration,
    type IShellQuotingOptions,
    type ITask,
    qualifiedLabel,
    type ShellQuoting,
} from "../common/tasks.ts";

export type ITaskEvent =
    | { readonly kind: "changed" }
    | {
          readonly kind: "start";
          readonly task: ITask;
          readonly terminalId: number;
          /** The definition with variables substituted; `CustomExecution` receives it. */
          readonly resolvedDefinition: Readonly<Record<string, unknown>>;
      }
    | { readonly kind: "processStarted"; readonly task: ITask; readonly terminalId: number; readonly processId: number }
    | {
          readonly kind: "processEnded";
          readonly task: ITask;
          readonly terminalId: number;
          readonly exitCode: number | undefined;
      }
    | { readonly kind: "active" | "inactive"; readonly task: ITask; readonly terminalId: number }
    /** No terminal — the task ended with its dependencies, without a command run. */
    | { readonly kind: "end"; readonly task: ITask; readonly terminalId: number | undefined }
    /** The task has started one of its `dependsOn`. */
    | { readonly kind: "dependsOnStarted"; readonly task: ITask }
    | {
          readonly kind: "terminated";
          readonly task: ITask;
          readonly terminalId: number;
          readonly exitReason: TerminalExitReason;
      };

/** `exitCode: undefined` means the terminal was closed. */
export interface ITaskSummary {
    readonly exitCode: number | undefined;
}

export type ITaskExecuteResult =
    | { readonly kind: "started"; readonly task: ITask; readonly promise: Promise<ITaskSummary> }
    | { readonly kind: "active"; readonly task: ITask; readonly promise: Promise<ITaskSummary> };

/** How long a background task's output is quiet before the last resource's markers are delivered, as upstream. */
const FORCE_DELIVERY_DELAY_MS = 3000;

/** Terminal process kind: only terminals of the same kind are reused. */
type TerminalKind = "process" | "custom";

interface ITerminalData {
    /** `getMapKey` of this terminal's last task. */
    lastTask: string;
    readonly group: string | undefined;
    readonly kind: TerminalKind;
}

interface IIdleTerminal {
    readonly key: string;
    readonly id: number;
    readonly data: ITerminalData;
}

type ProblemCollector = StartStopProblemCollector | WatchingProblemCollector;

interface IProblemCollection {
    readonly collector: ProblemCollector;
    readonly lines: IDisposable;
}

interface IActiveTask {
    readonly task: ITask;
    readonly terminalId: number;
    readonly terminal: ITerminalData;
    readonly summary: PromiseWithResolvers<ITaskSummary>;
    problems: IProblemCollection | undefined;
    /** Active events without their Inactive yet; a task that is not a background one is a single cycle. */
    openCycles: number;
    hasEndedCycle: boolean;
}

/** A task whose dependencies are running: it has no terminal yet. */
interface IWaitingTask {
    readonly task: ITask;
    readonly promise: Promise<ITaskSummary>;
}

interface ILaunchBase {
    readonly name: string;
    readonly message?: string;
    readonly waitOnExit: TerminalWaitOnExit;
    readonly resolvedDefinition: Readonly<Record<string, unknown>>;
    /** Resolved, with task variables substituted in `filePrefix`. */
    readonly matchers: readonly IProblemMatcher[];
}

/** The extension host runs the process in a pty of its own. */
interface ICustomLaunch extends ILaunchBase {
    readonly kind: "custom";
}

interface IProcessLaunch extends ILaunchBase {
    readonly kind: "process";
    readonly shellPath: string;
    readonly shellArgs: readonly string[];
    readonly cwd?: string;
    readonly env?: Readonly<Record<string, string>>;
}

type ILaunch = ICustomLaunch | IProcessLaunch;

/** `TerminalService` reads an undefined-valued key as absent; the spreads are for types only. */
function processOptionsOf(
    launch: IProcessLaunch,
): Pick<ITerminalCreateOptions, "shellPath" | "shellArgs" | "cwd" | "env" | "isFeatureTerminal"> {
    return {
        // Upstream `_createShellLaunchConfig`: a task's shell is not injected with shell integration.
        isFeatureTerminal: true,
        shellPath: launch.shellPath,
        shellArgs: launch.shellArgs,
        // Stryker disable ConditionalExpression: equivalent, see above
        ...(launch.cwd !== undefined ? { cwd: launch.cwd } : {}),
        ...(launch.env !== undefined ? { env: launch.env } : {}),
        // Stryker restore ConditionalExpression
    };
}

/** Where task problems go; `warn` writes to the `Tasks` log. */
export interface ITaskProblemsHost extends IProblemCollectorHost {
    warn(message: string): void;
    /** A matcher by name, with or without `$`: built-in or contributed by an extension. */
    resolveMatcher(name: string): IProblemMatcher | undefined;
}

/** A task terminal moved into the editor area is revealed as its tab. */
export type ITaskEditorTerminals = Pick<TerminalEditorService, "reveal">;

export interface ITaskRunContext {
    /** Substitutes the variables of a string or a JSON tree (a copy); an unresolvable one throws. */
    readonly resolve: <T>(value: T) => T;
    readonly platform: TaskPlatform;
    /** Where the task runs: its folder, for a task of no folder the window's first one. */
    readonly folder: IWorkspaceFolder | undefined;
    /** Upstream's `needsFolderQualification`: names and messages carry the task's folder. */
    readonly qualifyFolder: boolean;
}

/** Upstream's `_shellQuotes`. */
const POSIX_QUOTES: IShellQuotingOptions = {
    escape: { escapeChar: "\\", charsToEscape: " \"'" },
    strong: "'",
    weak: '"',
};
const POWERSHELL_QUOTES: IShellQuotingOptions = {
    escape: { escapeChar: "`", charsToEscape: " \"'()" },
    strong: "'",
    weak: '"',
};
const SHELL_QUOTES: ReadonlyMap<string, IShellQuotingOptions> = new Map([
    ["cmd", { strong: '"' }],
    ["powershell", POWERSHELL_QUOTES],
    ["bash", POSIX_QUOTES],
    ["zsh", POSIX_QUOTES],
]);
/** Upstream's `_osShellQuotes`: for a shell not in the table. */
const OS_SHELL_QUOTES: Readonly<Record<TaskPlatform, IShellQuotingOptions>> = {
    linux: POSIX_QUOTES,
    osx: POSIX_QUOTES,
    windows: POWERSHELL_QUOTES,
};

/** Upstream's `getWaitOnExitValue`. */
export function waitOnExitOf(presentation: IPresentationOptions, isBackground: boolean): TerminalWaitOnExit {
    if (presentation.close !== true) {
        if (presentation.reveal !== "never" || !isBackground || presentation.close === false) {
            if (presentation.panel === "new") return () => "Press any key to close the terminal.";
            if (presentation.showReuseMessage)
                return () => "Terminal will be reused by tasks, press any key to close it.";
            return true;
        }
    }
    return !presentation.close;
}

/** Error is the highest severity: "at least an error" is "an error". */
function hasErrors(collector: ProblemCollector | undefined): boolean {
    return collector?.maxMarkerSeverity === MarkerSeverity.Error;
}

export class TerminalTaskSystem extends Disposable {
    /** Keyed by `getMapKey`. */
    private readonly active = new Map<string, IActiveTask>();
    /** Keyed by `getMapKey`. */
    private readonly waiting = new Map<string, IWaitingTask>();
    private readonly terminals = new Map<number, ITerminalData>();
    /** `dedicated` (upstream's `_sameTaskTerminals`). */
    private readonly sameTaskTerminals = new Map<string, IIdleTerminal>();
    /** `shared`: last released goes first (upstream's `Touch.AsOld`). */
    private idleTaskTerminals: IIdleTerminal[] = [];
    private customTerminals: IExtensionPtyTerminals | undefined;

    private readonly onDidStateChangeEmitter = this.register(new Emitter<ITaskEvent>());
    public readonly onDidStateChange = this.onDidStateChangeEmitter.event;

    public constructor(
        private readonly terminalService: TerminalService,
        private readonly views: ViewsService,
        private readonly defaultShell: DefaultShellResolver,
        private readonly editorTerminals: ITaskEditorTerminals,
        private readonly problemsHost: ITaskProblemsHost,
    ) {
        super();
        this.register(
            terminalService.onDidExitInstance((instance) => {
                this.handleExit(instance.id, instance.exitCode, undefined);
            }),
        );
        this.register(
            terminalService.onDidDisposeInstance((instance) => {
                this.handleExit(instance.id, instance.exitCode, instance.exitReason);
                this.forgetTerminal(instance.id);
            }),
        );
        this.register(
            toDisposable(() => {
                for (const { problems } of this.active.values()) problems?.lines.dispose();
            }),
        );
    }

    /** Without the bridge there is nothing to run a `CustomExecution` task with. */
    public setCustomExecutionTerminals(terminals: IExtensionPtyTerminals | undefined): void {
        this.customTerminals = terminals;
    }

    public getActiveTasks(): readonly ITask[] {
        return [...this.waiting.values(), ...this.active.values()].map((a) => a.task);
    }

    /** The running tasks at work now: a background one only inside a cycle. */
    public getBusyTasks(): readonly ITask[] {
        return [...this.active.values()].filter((a) => a.openCycles > 0).map((a) => a.task);
    }

    /** The task has a terminal and is running in it. */
    public isActive(task: ITask): boolean {
        return this.active.has(getMapKey(task));
    }

    /** The task has not started yet: its dependencies are running. */
    public isWaiting(task: ITask): boolean {
        return this.waiting.has(getMapKey(task));
    }

    /** The running copy of the task, also one that waits for its dependencies. */
    public getRunning(task: ITask): ITaskExecuteResult | undefined {
        const key = getMapKey(task);
        const waiting = this.waiting.get(key);
        if (waiting !== undefined) return { kind: "active", ...waiting };
        const running = this.active.get(key);
        return running && { kind: "active", task: running.task, promise: running.summary.promise };
    }

    /**
     * If the same task is already running, returns `active` with its promise; the service decides (`instancePolicy`).
     * A variable that cannot be resolved is a refusal.
     */
    public run(task: ITask, context: ITaskRunContext): ITaskExecuteResult {
        return this.getRunning(task) ?? this.execute(task, this.launchOf(task, context));
    }

    /**
     * Runs the task when `prepare` is done with its dependencies; until then it is active without a terminal. A
     * summary instead of a context ends the task without a run of its own. A composite task may run in several copies,
     * as upstream. `onDependencyStarted` announces a dependency started for this task.
     */
    public runAfter(
        task: ITask,
        prepare: (onDependencyStarted: () => void) => Promise<ITaskRunContext | ITaskSummary>,
    ): ITaskExecuteResult {
        const running = isCompositeTask(task) ? undefined : this.getRunning(task);
        if (running !== undefined) return running;
        const key = getMapKey(task);
        const prepared = prepare(() => {
            this.fire({ kind: "dependsOnStarted", task });
        }).finally(() => {
            if (this.waiting.get(key) === waiting) this.waiting.delete(key);
        });
        const promise = prepared.then((outcome) => {
            if (!("exitCode" in outcome)) return this.run(task, outcome).promise;
            // Also for the extension host: it keeps the execution until the task ends.
            this.fire({ kind: "end", task, terminalId: undefined });
            this.fire({ kind: "changed" });
            return outcome;
        });
        const waiting: IWaitingTask = { task, promise };
        this.waiting.set(key, waiting);
        this.fire({ kind: "changed" });
        return { kind: "started", task, promise };
    }

    /**
     * When a task depending on this running one may go on: at its end, for a background one also as soon as it is
     * between the cycles of its problem matcher (upstream's `_getDependencyPromise` and `_executeDependencyTask`).
     */
    public whenReady({ task, promise }: ITaskExecuteResult): Promise<ITaskSummary> {
        if (!task.isBackground) return promise;
        const key = getMapKey(task);
        const active = this.active.get(key);
        if (active?.hasEndedCycle === true && active.openCycles === 0) return Promise.resolve({ exitCode: 0 });
        const inactive = Promise.withResolvers<ITaskSummary>();
        const listener = this.onDidStateChange((event) => {
            if (event.kind === "inactive" && getMapKey(event.task) === key) inactive.resolve({ exitCode: 0 });
        });
        return Promise.race([inactive.promise, promise]).finally(() => {
            listener.dispose();
        });
    }

    /** Closes the terminal; the task ends with a Terminated event. One that waits for its dependencies has none. */
    public async terminate(task: ITask): Promise<boolean> {
        const running = this.active.get(getMapKey(task));
        if (running === undefined) return false;
        this.terminalService.closeInstance(running.terminalId, "user");
        await running.summary.promise;
        return true;
    }

    public async terminateAll(): Promise<void> {
        await Promise.all(this.getActiveTasks().map((task) => this.terminate(task)));
    }

    /** A running task's terminal, otherwise the one where it ran last. */
    public revealTask(task: ITask): boolean {
        const id = this.terminalOf(task);
        if (id === undefined) return false;
        this.show(id, false);
        return true;
    }

    public isTaskVisible(task: ITask): boolean {
        const id = this.terminalOf(task);
        return (
            id !== undefined &&
            this.views.isViewShown(TERMINAL_VIEW_ID) &&
            // Stryker disable next-line OptionalChaining: equivalent: a task with a terminal always has an active instance (removed ones are forgotten)
            this.terminalService.getActiveInstance()?.id === id
        );
    }

    private terminalOf(task: ITask): number | undefined {
        const key = getMapKey(task);
        const running = this.active.get(key);
        if (running !== undefined) return running.terminalId;
        for (const [id, data] of this.terminals) if (data.lastTask === key) return id;
        return undefined;
    }

    private execute(task: ITask, launch: ILaunch): ITaskExecuteResult {
        const key = getMapKey(task);
        const [instance, terminal] = this.acquireTerminal(task, launch);
        const active: IActiveTask = {
            task,
            terminalId: instance.id,
            terminal,
            summary: Promise.withResolvers<ITaskSummary>(),
            problems: undefined,
            openCycles: 0,
            hasEndedCycle: false,
        };
        this.active.set(key, active);
        active.problems = task.isBackground
            ? this.watchProblems(active, launch.matchers, instance)
            : this.collectProblems(launch.matchers, instance);
        this.fire({ kind: "start", task, terminalId: instance.id, resolvedDefinition: launch.resolvedDefinition });
        if (!task.isBackground) this.beginCycle(active);
        // Our shell process is ready immediately (pid is known at creation); an extension
        // pty has no process, upstream reports pid -1 (`ExtHostPseudoterminal`).
        this.fire({ kind: "processStarted", task, terminalId: instance.id, processId: instance.processId ?? -1 });
        this.reveal(task, instance.id);
        this.fire({ kind: "changed" });
        return { kind: "started", task, promise: active.summary.promise };
    }

    private beginCycle(active: IActiveTask): void {
        active.openCycles++;
        this.fire({ kind: "active", task: active.task, terminalId: active.terminalId });
    }

    private endCycle(active: IActiveTask): void {
        active.openCycles--;
        active.hasEndedCycle = true;
        this.fire({ kind: "inactive", task: active.task, terminalId: active.terminalId });
    }

    /** Upstream's `WatchingProblemCollector` over the terminal's lines. */
    private watchProblems(
        active: IActiveTask,
        matchers: readonly IProblemMatcher[],
        instance: ITerminalInstance,
    ): IProblemCollection | undefined {
        if (matchers.length === 0) return undefined;
        const collector = new WatchingProblemCollector(matchers, this.problemsHost);
        if (!collector.isWatching()) {
            this.problemsHost.warn(
                `Task ${active.task._label} is a background task but uses a problem matcher without a background pattern`,
            );
            return undefined;
        }
        collector.onDidStateChange(({ kind }) => {
            if (kind === "backgroundProcessingBegins") {
                this.beginCycle(active);
                return;
            }
            this.endCycle(active);
            if (active.openCycles === 0 && hasErrors(collector)) this.revealCycleErrors(active);
        });
        collector.aboutToStart();
        const delivery = new RunOnceScheduler(() => {
            collector.forceDelivery();
        }, FORCE_DELIVERY_DELAY_MS);
        const listener = instance.session.onLineData((line) => {
            collector.processLine(line);
            delivery.schedule();
        });
        return { collector, lines: combinedDisposable(listener, delivery) };
    }

    private revealCycleErrors({ task, terminalId }: IActiveTask): void {
        const { reveal, revealProblems } = task.command.presentation;
        if (revealProblems === "onProblem") this.views.openView(PROBLEMS_VIEW_ID);
        // The last lines may be processed after the terminal was closed.
        else if (reveal === "silent" && this.terminals.has(terminalId)) this.show(terminalId, false);
    }

    /** Upstream's `StartStopProblemCollector` over the terminal's lines. */
    private collectProblems(
        matchers: readonly IProblemMatcher[],
        instance: ITerminalInstance,
    ): IProblemCollection | undefined {
        if (matchers.length === 0) return undefined;
        const collector = new StartStopProblemCollector(matchers, this.problemsHost);
        const lines = instance.session.onLineData((line) => {
            collector.processLine(line);
        });
        return { collector, lines };
    }

    /**
     * Reuses an idle terminal (`dedicated`: its own; `shared`: its own or one of the same `presentation.group`)
     * or creates a new one.
     */
    private acquireTerminal(task: ITask, launch: ILaunch): [ITerminalInstance, ITerminalData] {
        const key = getMapKey(task);
        const { panel, group, clear } = task.command.presentation;
        const reuse = this.takeTerminalToReuse(key, panel, group, launch.kind);
        if (reuse !== undefined) {
            // An idle terminal is always relaunched: a removed one is already forgotten (`forgetTerminal`).
            const relaunched = this.terminalService.relaunchInstance(reuse.id, {
                name: launch.name,
                ...(launch.kind === "process" ? processOptionsOf(launch) : {}),
                // Stryker disable next-line ConditionalExpression: equivalent, see `processOptionsOf`
                ...(launch.message !== undefined ? { message: launch.message } : {}),
                waitOnExit: launch.waitOnExit,
                clear,
            });
            if (relaunched !== undefined) {
                reuse.data.lastTask = key;
                return [relaunched, reuse.data];
            }
        }
        const instance = this.createTerminal(launch);
        const data: ITerminalData = { lastTask: key, group, kind: launch.kind };
        this.terminals.set(instance.id, data);
        return [instance, data];
    }

    private takeTerminalToReuse(
        key: string,
        panel: IPresentationOptions["panel"],
        group: string | undefined,
        kind: TerminalKind,
    ): IIdleTerminal | undefined {
        if (panel === "dedicated") {
            const own = this.sameTaskTerminals.get(key);
            // Stryker disable next-line CallExpression: equivalent: the entry is overwritten on task exit, and a removed terminal clears it anyway
            this.sameTaskTerminals.delete(key);
            return own?.data.kind === kind ? own : undefined;
        }
        if (panel !== "shared") return undefined;
        // The task's own idle terminal first; otherwise the first idle one of the same group.
        const own = this.idleTaskTerminals.findIndex((idle) => idle.key === key && idle.data.kind === kind);
        const index =
            own !== -1
                ? own
                : this.idleTaskTerminals.findIndex((idle) => idle.data.group === group && idle.data.kind === kind);
        if (index === -1) return undefined;
        const [idle] = this.idleTaskTerminals.splice(index, 1);
        return idle;
    }

    private createTerminal(launch: ILaunch): ITerminalInstance {
        if (launch.kind === "custom") {
            const terminals = this.customTerminals;
            if (terminals === undefined) {
                throw new Error("Tasks with a custom execution need the extension host, which is not running.");
            }
            const id = terminals.createPtyInstance({
                name: launch.name,
                ...(launch.message !== undefined ? { message: launch.message } : {}),
                waitOnExit: launch.waitOnExit,
            });
            const instance = this.terminalService.getInstance(id);
            if (instance === null) throw new Error(`Failed to create terminal for task ${launch.name}`);
            return instance;
        }
        return this.terminalService.createInstance({
            name: launch.name,
            ...processOptionsOf(launch),
            // Stryker disable next-line ConditionalExpression: equivalent, see `processOptionsOf`
            ...(launch.message !== undefined ? { message: launch.message } : {}),
            waitOnExit: launch.waitOnExit,
        });
    }

    /**
     * No `reason`: the process exited by itself; with one, the terminal was closed. The task ends once. With
     * problem matchers the end events wait for the last lines to become markers.
     */
    private handleExit(terminalId: number, exitCode: number | undefined, reason: TerminalExitReason | undefined): void {
        const entry = [...this.active].find(([, a]) => a.terminalId === terminalId);
        if (entry === undefined) return;
        const [key, active] = entry;
        const { task, problems } = active;
        this.active.delete(key);
        this.fire({ kind: "changed" });
        // A process that exited by itself leaves the terminal idle so it can be reused.
        if (reason === undefined) {
            const idle: IIdleTerminal = { key, id: terminalId, data: active.terminal };
            if (task.command.presentation.panel === "dedicated") this.sameTaskTerminals.set(key, idle);
            if (task.command.presentation.panel === "shared") {
                this.idleTaskTerminals = [idle, ...this.idleTaskTerminals.filter((other) => other.key !== key)];
            }
        }
        if (problems === undefined) {
            this.endTask(active, exitCode, reason, undefined);
            return;
        }
        problems.lines.dispose();
        void problems.collector.done().then(() => {
            this.endTask(active, exitCode, reason, problems.collector);
        });
    }

    private endTask(
        active: IActiveTask,
        exitCode: number | undefined,
        reason: TerminalExitReason | undefined,
        collector: ProblemCollector | undefined,
    ): void {
        const { task, terminalId } = active;
        const { reveal, revealProblems } = task.command.presentation;
        const foundProblems = collector !== undefined && collector.numberOfMatches > 0;
        // A background task's problems are gone with it: they were shown at the end of a cycle.
        if (!task.isBackground && revealProblems === "onProblem" && foundProblems) {
            this.views.openView(PROBLEMS_VIEW_ID);
        } else if (reason === undefined && reveal === "silent" && (exitCode !== 0 || hasErrors(collector))) {
            // `silent` reveals the terminal only if the task failed or its output has errors.
            this.show(terminalId, false);
        }
        this.fire({ kind: "processEnded", task, terminalId, exitCode });
        while (active.openCycles > 0) this.endCycle(active);
        this.fire({ kind: "end", task, terminalId });
        if (reason !== undefined) this.fire({ kind: "terminated", task, terminalId, exitReason: reason });
        active.summary.resolve({ exitCode });
    }

    private forgetTerminal(id: number): void {
        const data = this.terminals.get(id);
        if (data === undefined) return;
        this.terminals.delete(id);
        // Stryker disable next-line ConditionalExpression,CallExpression: a stale entry for a removed own terminal is unobservable: relaunching a removed id gives undefined and a new terminal
        if (this.sameTaskTerminals.get(data.lastTask)?.id === id) this.sameTaskTerminals.delete(data.lastTask);
        this.idleTaskTerminals = this.idleTaskTerminals.filter((idle) => idle.id !== id);
    }

    /** `revealProblems: always` shows Problems instead of the terminal. */
    private reveal(task: ITask, terminalId: number): void {
        const { reveal, focus, revealProblems } = task.command.presentation;
        if (revealProblems === "always") this.views.openView(PROBLEMS_VIEW_ID);
        else if (focus || reveal === "always") this.show(terminalId, focus);
    }

    /**
     * A terminal in the editor area is revealed as its tab and the panel is left alone (upstream `revealTerminal`).
     * The `silent` failure and `revealTask` paths do the same, unlike upstream's blind `showPanel`.
     */
    private show(terminalId: number, focus: boolean): void {
        this.terminalService.showInstance(terminalId);
        // Stryker disable next-line OptionalChaining: equivalent: only live task terminals are shown (removed ones are forgotten)
        if (this.terminalService.getInstance(terminalId)?.target === "editor") {
            // Upstream `setActiveInstance`: the tab is the active terminal even when revealed in an inactive group.
            this.terminalService.setActiveEditorInstance(terminalId);
            this.editorTerminals.reveal(terminalId, !focus);
            return;
        }
        this.views.openView(TERMINAL_VIEW_ID, false, false);
        if (focus) this.terminalService.focusActive();
    }

    private fire(event: ITaskEvent): void {
        this.onDidStateChangeEmitter.fire(event);
    }

    private launchOf(task: ITask, context: ITaskRunContext): ILaunch {
        const { command } = task;
        const { resolve } = context;
        const waitOnExit = waitOnExitOf(command.presentation, task.isBackground);
        const name = context.qualifyFolder ? qualifiedLabel(task) : task.name;
        const messageFolder = context.qualifyFolder ? task.source.folder : undefined;
        const { _key: _ignored, ...resolvedDefinition } = resolve(task.definition);
        const matchers = this.resolveMatchers(task, context);
        if (command.runtime === "custom") {
            return {
                kind: "custom",
                name,
                waitOnExit,
                resolvedDefinition,
                matchers,
                ...(command.presentation.echo ? { message: executingMessage(task._label) } : {}),
            };
        }
        const options = command.options ?? {};
        const cwd = cwdOf(context.folder, resolve(options.cwd));
        const env = resolve(options.env);
        const unresolvedCommand = command.name ?? "";
        const commandName = resolve(unresolvedCommand);
        const args = resolve(command.args ?? []);
        const base = {
            kind: "process" as const,
            name,
            waitOnExit,
            resolvedDefinition,
            matchers,
            cwd,
            // Stryker disable next-line ConditionalExpression: equivalent: env: undefined is dropped on terminal create and relaunch
            ...(env !== undefined ? { env } : {}),
        };
        if (command.runtime === "process") {
            const executable = commandValue(commandName);
            const argValues = args.map(commandValue);
            return {
                ...base,
                shellPath: executable,
                shellArgs: argValues,
                ...(command.presentation.echo
                    ? { message: executingMessage(`${executable} ${argValues.join(" ")}`, messageFolder?.name) }
                    : {}),
            };
        }
        const shell = this.shellOf(options.shell, resolve);
        const commandLine = buildShellCommandLine(
            context.platform,
            shell.executable,
            options.shell,
            commandName,
            unresolvedCommand,
            args,
        );
        return {
            ...base,
            shellPath: shell.executable,
            shellArgs: shellArgsOf(context.platform, shell, commandLine),
            ...(command.presentation.echo
                ? {
                      message: executingMessage(
                          commandLine,
                          // Upstream names the directory the command line runs in.
                          messageFolder && paths.basename(String(cwd)),
                      ),
                  }
                : {}),
        };
    }

    /** Upstream's `_resolveMatchers`: a name with or without `$`; an unknown one is reported and skipped. */
    private resolveMatchers(task: ITask, { folder, resolve }: ITaskRunContext): IProblemMatcher[] {
        const result: IProblemMatcher[] = [];
        for (const value of task.problemMatchers) {
            const matcher = typeof value === "string" ? this.namedMatcher(value) : value;
            if (matcher === undefined) continue;
            const prefix = filePrefixIn(folder, matcher);
            if (prefix === undefined) result.push(matcher);
            else if (typeof prefix === "string") result.push({ ...matcher, filePrefix: resolve(prefix) });
            else {
                result.push({
                    ...matcher,
                    filePrefix: mapLocations(prefix, resolve),
                });
            }
        }
        return result;
    }

    private namedMatcher(name: string): IProblemMatcher | undefined {
        const matcher = this.problemsHost.resolveMatcher(name);
        if (matcher === undefined) {
            this.problemsHost.warn(`Problem matcher ${name} can't be resolved. The matcher will be ignored`);
        }
        return matcher;
    }

    private shellOf(
        shell: IShellConfiguration | undefined,
        resolve: (value: string) => string,
    ): { executable: string; args: string[]; specified: boolean } {
        const fallback = this.defaultShell();
        const executable = shell?.executable === undefined ? fallback : resolve(shell.executable);
        // A custom shell gets none of the system shell's args (upstream uses the profile args).
        const args = shell?.args === undefined ? [] : shell.args.map(resolve);
        return { executable, args, specified: shell?.executable !== undefined };
    }
}

/** A relative `cwd` is resolved against the folder; without `cwd`, the folder or the terminal's directory. */
function cwdOf(folder: IWorkspaceFolder | undefined, cwd: string | undefined): string | undefined {
    if (cwd === undefined) return folder?.uri.fsPath;
    return paths.isAbsolute(cwd) || folder === undefined ? cwd : paths.join(folder.uri.fsPath, cwd);
}

function executingMessage(text: string, folder?: string): string {
    const executing = folder === undefined ? "Executing task" : `Executing task in folder ${folder}`;
    return formatMessageForTerminal(`${executing}: ${text}`, { excludeLeadingNewLine: true });
}

function commandValue(value: CommandString): string {
    return typeof value === "string" ? value : value.value;
}

/**
 * What {@link TerminalTaskSystem} resolves variables in (upstream's `_collectTaskVariables`): the command with its
 * options, the definition and the `filePrefix` of inline matchers. A named matcher brings no `${input:…}`.
 */
export function variableSourcesOf(task: ITask, folder: IWorkspaceFolder | undefined): unknown {
    const prefixes = task.problemMatchers.map((matcher) =>
        // Stryker disable next-line ConditionalExpression,StringLiteral: equivalent: a string has no `filePrefix` either
        typeof matcher === "string" ? undefined : filePrefixIn(folder, matcher),
    );
    return [task.command, task.definition, prefixes];
}

/**
 * `${workspaceFolder}` is what a matcher without a location gets, so it means the folder the task runs in: resolved as
 * a variable, it would fail a task of no folder over something its author never wrote.
 */
function filePrefixIn(
    folder: IWorkspaceFolder | undefined,
    { filePrefix }: IProblemMatcher,
): IProblemMatcher["filePrefix"] {
    if (filePrefix === undefined || folder === undefined) return filePrefix;
    const inFolder = (value: string): string => (value === "${workspaceFolder}" ? folder.uri.fsPath : value);
    return typeof filePrefix === "string" ? inFolder(filePrefix) : mapLocations(filePrefix, inFolder);
}

function mapLocations(locations: ISearchFileLocationArgs, map: (value: string) => string): ISearchFileLocationArgs {
    const mapAll = (value: string | readonly string[] | undefined): string | string[] | undefined =>
        typeof value === "string" ? map(value) : value?.map(map);
    return { include: mapAll(locations.include), exclude: mapAll(locations.exclude) };
}

/** By the shell's OS (upstream uses the process OS, which is the same thing). */
function pathsOf(platform: TaskPlatform): typeof paths.posix {
    return platform === "windows" ? paths.win32 : paths.posix;
}

/** Upstream's `_createShellLaunchConfig`; the command line goes last. */
export function shellArgsOf(
    platform: TaskPlatform,
    shell: { readonly executable: string; readonly args: readonly string[]; readonly specified: boolean },
    commandLine: string,
): string[] {
    const toAdd: string[] = [];
    if (!shell.specified) {
        const basename = pathsOf(platform).basename(shell.executable).toLowerCase();
        if (platform !== "windows") toAdd.push("-c");
        else if (basename === "powershell.exe" || basename === "pwsh.exe") toAdd.push("-Command");
        else if (basename === "bash.exe" || basename === "zsh.exe" || basename === "nu.exe") toAdd.push("-c");
        else if (basename === "wsl.exe") toAdd.push("-e");
        else toAdd.push("/d", "/c");
    }
    return [...addAllArguments(toAdd, shell.args), commandLine];
}

/** Upstream's `_addAllArgument`: don't duplicate an argument already followed by a non-flag tail. */
function addAllArguments(toAdd: readonly string[], configured: readonly string[]): string[] {
    const combined = [...configured];
    for (const element of toAdd) {
        // Upstream also checks "not last": the last one has an empty tail and the answer
        // is the same (`false`), so the check is omitted.
        const shouldAdd = configured.every((arg, index) => {
            if (arg.toLowerCase() === element) {
                return !configured.slice(index + 1).every((rest) => rest.startsWith("-"));
            }
            return true;
        });
        if (shouldAdd) combined.push(element);
    }
    return combined;
}

/** Upstream's `_buildShellCommandLine`; a command line without args goes as is. */
export function buildShellCommandLine(
    platform: TaskPlatform,
    shellExecutable: string,
    shellOptions: IShellConfiguration | undefined,
    command: CommandString,
    originalCommand: CommandString,
    args: readonly CommandString[],
): string {
    const basename = pathsOf(platform).parse(shellExecutable).name.toLowerCase();
    const quotes: IShellQuotingOptions =
        shellOptions?.quoting ?? SHELL_QUOTES.get(basename) ?? OS_SHELL_QUOTES[platform];

    const needsQuotes = (value: string): boolean => {
        // Already fully quoted: leave as is. Upstream's length check (`>= 2`) is
        // omitted: a single quote character makes the loop below return `false`.
        // Stryker disable next-line ConditionalExpression: `q !== undefined` → true is equivalent: find returns the same undefined
        const first = [quotes.strong, quotes.weak].find((q) => q !== undefined && value.startsWith(q));
        if (first !== undefined && value.endsWith(first)) return false;
        let quote: string | undefined;
        // Stryker disable next-line EqualityOperator: equivalent: an extra step past the end (undefined char) changes nothing
        for (let i = 0; i < value.length; i++) {
            const ch = value[i];
            if (ch === quote) quote = undefined;
            else if (quote !== undefined) continue;
            else if (ch === quotes.escape) i++;
            else if (ch === quotes.strong || ch === quotes.weak) quote = ch;
            else if (ch === " ") return true;
        }
        return false;
    };

    const quote = (value: string, kind: ShellQuoting): [string, boolean] => {
        if (kind === "strong" && quotes.strong !== undefined) return [quotes.strong + value + quotes.strong, true];
        if (kind === "weak" && quotes.weak !== undefined) return [quotes.weak + value + quotes.weak, true];
        if (kind === "escape" && quotes.escape !== undefined) {
            if (typeof quotes.escape === "string") return [value.replace(/ /g, `${quotes.escape} `), true];
            const { escapeChar, charsToEscape } = quotes.escape;
            const chars: string[] = [];
            for (const ch of charsToEscape) chars.push(`\\${ch}`);
            return [value.replace(new RegExp(`[${chars.join(",")}]`, "g"), (match) => escapeChar + match), true];
        }
        return [value, false];
    };

    const quoteIfNecessary = (value: CommandString): [string, boolean] => {
        if (typeof value !== "string") return quote(value.value, value.quoting);
        return needsQuotes(value) ? quote(value, "strong") : [value, false];
    };

    // A command without args is the old "whole command line in command" model:
    // keep it as is if substitution did not change it or the source already has spaces.
    if (
        args.length === 0 &&
        typeof command === "string" &&
        // Stryker disable next-line ConditionalExpression: equivalent: the same string not needing quotes also goes as is below, and needsQuotes of an object is false
        (command === originalCommand || (typeof originalCommand === "string" && needsQuotes(originalCommand)))
    ) {
        return command;
    }

    const result: string[] = [];
    const [commandValueQuoted, commandQuoted] = quoteIfNecessary(command);
    result.push(commandValueQuoted);
    let argQuoted = false;
    for (const arg of args) {
        const [value, quoted] = quoteIfNecessary(arg);
        result.push(value);
        argQuoted = argQuoted || quoted;
    }
    let commandLine = result.join(" ");
    if (platform === "windows") {
        if (basename === "cmd" && commandQuoted && argQuoted) commandLine = `"${commandLine}"`;
        else if ((basename === "powershell" || basename === "pwsh") && commandQuoted) commandLine = `& ${commandLine}`;
    }
    return commandLine;
}
