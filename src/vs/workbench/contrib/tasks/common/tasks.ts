import type { Uri } from "../../../../base/common/uri.ts";
import type { IWorkspaceFolder } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import type { IKeyedTaskIdentifier, ITaskIdentifier } from "../../../api/common/taskIdentity.ts";

import type { IProblemMatcher } from "./problemMatcher.ts";

export type RuntimeType = "shell" | "process" | "custom";

export type ShellQuoting = "escape" | "strong" | "weak";

export interface IQuotedString {
    readonly value: string;
    readonly quoting: ShellQuoting;
}

export type CommandString = string | IQuotedString;

export interface IShellQuotingOptions {
    readonly escape?: string | { readonly escapeChar: string; readonly charsToEscape: string };
    readonly strong?: string;
    readonly weak?: string;
}

export interface IShellConfiguration {
    readonly executable?: string;
    readonly args?: readonly string[];
    readonly quoting?: IShellQuotingOptions;
}

/** `env` goes on top of the inherited one. */
export interface ICommandOptions {
    readonly cwd?: string;
    readonly env?: Readonly<Record<string, string>>;
    readonly shell?: IShellConfiguration;
}

export type RevealKind = "always" | "silent" | "never";

export type PanelKind = "shared" | "dedicated" | "new";

/**
 * Controls whether the problems panel is revealed when running this task or not. Takes precedence over option
 * "reveal". Default is "never".
 */
export type RevealProblemKind = "always" | "onProblem" | "never";

export interface IPresentationOptions {
    readonly echo: boolean;
    readonly reveal: RevealKind;
    readonly revealProblems: RevealProblemKind;
    readonly focus: boolean;
    readonly panel: PanelKind;
    readonly showReuseMessage: boolean;
    readonly clear: boolean;
    readonly group?: string;
    readonly close?: boolean;
}

/** Upstream's `PresentationOptions.defaults`. */
export const DEFAULT_PRESENTATION: IPresentationOptions = {
    echo: true,
    reveal: "always",
    revealProblems: "never",
    focus: false,
    panel: "shared",
    showReuseMessage: true,
    clear: false,
};

export type InstancePolicy = "terminateNewest" | "terminateOldest" | "prompt" | "warn" | "silent";

/** Task `runOptions` (`IRunOptions`); `runOn` is not supported (docs/TODO/Tasks.md). */
export interface IRunOptions {
    readonly reevaluateOnRerun: boolean;
    readonly instanceLimit: number;
    readonly instancePolicy: InstancePolicy;
}

/** Upstream's `RunOptions.defaults`. */
export const DEFAULT_RUN_OPTIONS: IRunOptions = { reevaluateOnRerun: true, instanceLimit: 1, instancePolicy: "prompt" };

/** `custom` has no command, and neither has a task made of its `dependsOn` alone ({@link isCompositeTask}). */
export interface ICommandConfiguration {
    readonly runtime: RuntimeType;
    readonly name?: CommandString;
    readonly args?: readonly CommandString[];
    readonly options?: ICommandOptions;
    readonly presentation: IPresentationOptions;
}

export type TaskScopeKind = "global" | "workspace" | "folder";

/** The file a configured task is written in. */
export type ConfiguredTaskSource =
    | {
          /** The folder's tasks.json. */
          readonly kind: "workspace";
          readonly label: "Workspace";
          readonly folder: IWorkspaceFolder;
          readonly scope?: undefined;
      }
    | {
          /** The `tasks` block of the `.code-workspace` file: a task of no folder (upstream gives it the first one). */
          readonly kind: "workspaceFile";
          readonly label: "Workspace";
          readonly folder: undefined;
          readonly file: Uri;
          readonly scope?: undefined;
      };

export function folderTaskSource(folder: IWorkspaceFolder): ConfiguredTaskSource {
    return { kind: "workspace", label: "Workspace", folder };
}

export function workspaceFileTaskSource(file: Uri): ConfiguredTaskSource {
    return { kind: "workspaceFile", label: "Workspace", folder: undefined, file };
}

/** Where an entry of the `tasks` list is. */
export interface ITaskConfigEntry {
    readonly source: ConfiguredTaskSource;
    readonly index: number;
}

export type TaskSource =
    | ConfiguredTaskSource
    | {
          readonly kind: "extension";
          /** The task label is "{label}: {name}". */
          readonly label: string;
          readonly extensionId: string;
          readonly scope: TaskScopeKind;
          readonly folder: IWorkspaceFolder | undefined;
      };

/** A task of the same folder (or of the workspace file) that runs first. */
export interface ITaskDependency {
    /** The file the reference is written in: the task is looked up among its tasks. */
    readonly source: ConfiguredTaskSource;
    /** A label or a definition. */
    readonly task: string | ITaskIdentifier;
}

export type DependsOrder = "parallel" | "sequence";

/** Written in tasks.json only: a task of an extension gets them from its entry there. */
export interface ITaskDependencies {
    /** Never empty. */
    readonly dependsOn?: readonly ITaskDependency[];
    /** Absent means `parallel`. */
    readonly dependsOrder?: DependsOrder;
}

/** A name (`$eslint-stylish`, resolved when the task runs) or an inline matcher from tasks.json. */
export type TaskProblemMatcher = string | IProblemMatcher;

export interface ITaskGroup {
    /** One of {@link isTaskGroupId} in tasks.json; an extension's task may have any. */
    readonly id: string;
    /** A string (tasks.json only) is a glob: the task is the default one for the files it matches. */
    readonly isDefault?: boolean | string;
}

/** Upstream's `TaskGroup.is`. */
export function isTaskGroupId(value: unknown): value is string {
    return value === "clean" || value === "build" || value === "rebuild" || value === "test";
}

/**
 * Upstream's `CustomTask`/`ContributedTask` in one shape. A reread tasks.json
 * gives new objects; the same task is recognized by {@link getMapKey}.
 */
export interface ITask extends ITaskDependencies {
    /**
     * Unique among the tasks of all folders. A provider task: `contributedTaskId`; a configured one: `$core.${label}`,
     * in a `.code-workspace` window with the folder's path before the label.
     */
    readonly _id: string;
    /** Label in pickers and the terminal name: "{source}: {name}" for a provider task. */
    readonly _label: string;
    readonly name: string;
    readonly type: string;
    readonly source: TaskSource;
    readonly definition: IKeyedTaskIdentifier;
    readonly command: ICommandConfiguration;
    readonly isBackground: boolean;
    readonly detail?: string;
    readonly hide?: boolean;
    /** Run Build Task and Run Test Task choose by it. */
    readonly group?: ITaskGroup;
    readonly problemMatchers: readonly TaskProblemMatcher[];
    readonly hasDefinedMatchers: boolean;
    readonly runOptions: IRunOptions;
    /** The task's entry; absent for a provider task without customization. */
    readonly config?: ITaskConfigEntry;
}

/** Values set here override the provider's fields (upstream's `createCustomTask`). */
export interface ITaskCustomization extends ITaskDependencies {
    readonly label?: string;
    readonly detail?: string;
    readonly hide?: boolean;
    readonly group?: ITaskGroup;
    readonly isBackground?: boolean;
    readonly problemMatchers?: readonly TaskProblemMatcher[];
    readonly presentation?: Partial<IPresentationOptions>;
    readonly options?: ICommandOptions;
    readonly runOptions: IRunOptions;
}

/** Not a task yet: it is looked up among provider tasks by definition key. */
export interface IConfiguringTask {
    /** `${extension}.${_key}` of the provider task this entry customizes. */
    readonly _id: string;
    /** The entry's `label` or "{type}: {first required property}". */
    readonly _label: string;
    readonly type: string;
    readonly configures: IKeyedTaskIdentifier;
    readonly config: ITaskConfigEntry;
    readonly customization: ITaskCustomization;
    /** As in the file, for the "provider did not contribute such a task" message. */
    readonly element: Readonly<Record<string, unknown>>;
}

export function isConfiguredTask(task: ITask): boolean {
    return task.config !== undefined;
}

/** Upstream's `_isTaskEmpty`: nothing of its own to run, only `dependsOn`. */
export function isCompositeTask({ command }: ITask): boolean {
    return command.runtime !== "custom" && command.name === undefined;
}

export function isSameFolder(a: IWorkspaceFolder | undefined, b: IWorkspaceFolder | undefined): boolean {
    return a?.uri.toString() === b?.uri.toString();
}

/** Upstream's `getQualifiedLabel`: the terminal name in a `.code-workspace` window. */
export function qualifiedLabel(task: ITask): string {
    const folder = task.source.folder;
    return folder === undefined ? task._label : `${task._label} (${folder.name})`;
}

/** Used to find the running copy and the terminal to reuse. */
export function getMapKey(task: ITask): string {
    const { source, _id } = task;
    const folder = source.folder?.uri.toString();
    if (source.kind !== "extension") return `${folder ?? source.kind}|${_id}`;
    return folder === undefined ? `${source.scope}|${_id}` : `${source.scope}|${folder}|${_id}`;
}

/** A string is a label (for a tasks.json task it is the `label`); a definition matches by `_key`. */
export function taskMatches(task: ITask, key: string | IKeyedTaskIdentifier): boolean {
    if (typeof key === "string") return key === task._label;
    return task.definition._key === key._key;
}

export function compareTasks(a: ITask, b: ITask): number {
    return a._label.localeCompare(b._label);
}
