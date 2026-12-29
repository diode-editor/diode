import { getMapKey, isCompositeTask, type ITask, type ITaskDependency } from "../common/tasks.ts";

import type { ITaskExecuteResult, ITaskRunContext, ITaskSummary, TerminalTaskSystem } from "./terminalTaskSystem.ts";

export interface ITaskTreeHost {
    resolveDependency(dependency: ITaskDependency): Promise<ITask | undefined>;
    /** Asks for the task's inputs; `undefined` — the user cancelled. */
    contextOf(task: ITask): Promise<ITaskRunContext | undefined>;
    /** A message for the `Tasks` output, which is shown. */
    report(message: string): void;
}

const SUCCESS: ITaskSummary = { exitCode: 0 };

/**
 * One run of a task with everything it depends on: upstream's `_executeTask`. A task that several others of the tree
 * depend on runs once.
 */
export class TaskTreeRun {
    /** The dependencies met so far, by `getMapKey`. */
    private readonly encountered = new Map<string, Promise<ITaskSummary>>();
    /**
     * Whom each task waits for, by `getMapKey`. Upstream only looks at the ancestors, and two parallel dependencies
     * that depend on each other wait forever there.
     */
    private readonly waitsFor = new Map<string, Set<string>>();

    public constructor(
        private readonly system: TerminalTaskSystem,
        private readonly host: ITaskTreeHost,
    ) {}

    /** `undefined` — the user cancelled an input of the task; one with dependencies has started by then. */
    public async start(task: ITask): Promise<ITaskExecuteResult | undefined> {
        // A running task asks for no inputs: its instancePolicy decides (upstream checks before acquiring input). A
        // composite one may run in several copies, as upstream.
        const running = isCompositeTask(task) ? undefined : this.system.getRunning(task);
        if (running !== undefined) return running;
        const { dependsOn } = task;
        if (dependsOn !== undefined) return this.system.runAfter(task, () => this.prepare(task, dependsOn));
        const context = await this.host.contextOf(task);
        return context && this.system.run(task, context);
    }

    private async prepare(task: ITask, dependsOn: readonly ITaskDependency[]): Promise<ITaskRunContext | ITaskSummary> {
        const summary = await this.runDependencies(task, dependsOn);
        if (summary.exitCode !== 0 || isCompositeTask(task)) return summary;
        // As upstream, a cancelled input is a success without a run.
        return (await this.host.contextOf(task)) ?? SUCCESS;
    }

    /** The first failure, or a success. */
    private async runDependencies(task: ITask, dependsOn: readonly ITaskDependency[]): Promise<ITaskSummary> {
        const runs: Promise<ITaskSummary>[] = [];
        for (const dependency of dependsOn) {
            const resolved = await this.host.resolveDependency(dependency);
            if (resolved === undefined) {
                this.host.report(unresolvedMessage(dependency));
                continue;
            }
            const run = this.runDependency(task, resolved);
            // It may fail while the next dependency is being looked up; the failure is read below.
            run.catch(() => undefined);
            runs.push(run);
            if (task.dependsOrder === "sequence" && (await run).exitCode !== 0) break;
        }
        return (await Promise.all(runs)).find(({ exitCode }) => exitCode !== 0) ?? SUCCESS;
    }

    private runDependency(parent: ITask, task: ITask): Promise<ITaskSummary> {
        const key = getMapKey(task);
        const parentKey = getMapKey(parent);
        if (this.isWaitingFor(key, parentKey)) {
            this.host.report(`There is a dependency cycle. See task "${task._label}".`);
            // No exit code, as upstream: whoever is on the cycle does not run.
            return Promise.resolve({ exitCode: undefined });
        }
        const waitsFor = this.waitsFor.get(parentKey) ?? new Set();
        this.waitsFor.set(parentKey, waitsFor.add(key));
        let run = this.encountered.get(key);
        if (run === undefined) {
            const running = this.system.getRunning(task);
            if (running === undefined) this.system.announceDependencyStart(parent);
            run = running === undefined ? this.startDependency(task) : this.system.whenReady(running);
            this.encountered.set(key, run);
        }
        return run;
    }

    private async startDependency(task: ITask): Promise<ITaskSummary> {
        const result = await this.start(task);
        return result === undefined ? SUCCESS : this.system.whenReady(result);
    }

    /** Whether `key` is `target` or waits for it, also through others. */
    private isWaitingFor(key: string, target: string): boolean {
        return key === target || [...(this.waitsFor.get(key) ?? [])].some((next) => this.isWaitingFor(next, target));
    }
}

function unresolvedMessage({ source, task }: ITaskDependency): string {
    const name = typeof task === "string" ? task : JSON.stringify(task);
    const place = source.kind === "workspaceFile" ? source.file : source.folder.uri;
    return `Couldn't resolve dependent task '${name}' in workspace folder '${place.toString()}'`;
}
