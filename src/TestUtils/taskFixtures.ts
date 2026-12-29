import { expect } from "vitest";

import { Uri } from "../vs/base/common/uri.ts";
import type { IWorkspaceFolder } from "../vs/platform/workspace/common/iWorkspaceContextService.ts";
import { contributedTaskId, createTaskIdentifier } from "../vs/workbench/api/common/taskIdentity.ts";
import type { ITaskRunContext } from "../vs/workbench/contrib/tasks/browser/terminalTaskSystem.ts";
import {
    DEFAULT_PRESENTATION,
    DEFAULT_RUN_OPTIONS,
    folderTaskSource,
    type ICommandConfiguration,
    type IPresentationOptions,
    type IRunOptions,
    type ITask,
    type ITaskDependencies,
    type ITaskGroup,
    type TaskProblemMatcher,
} from "../vs/workbench/contrib/tasks/common/tasks.ts";
import {
    type IVariableResolveContext,
    resolveVariables,
} from "../vs/workbench/services/configurationResolver/common/variableResolver.ts";

export const TASK_FOLDER: IWorkspaceFolder = { uri: Uri.file("/ws"), name: "ws", index: 0 };

export interface ITaskFixtureOptions {
    readonly label?: string;
    readonly command?: Partial<Omit<ICommandConfiguration, "presentation">>;
    readonly presentation?: Partial<IPresentationOptions>;
    readonly runOptions?: Partial<IRunOptions>;
    readonly isBackground?: boolean;
    readonly extension?: { readonly type: string; readonly extensionId: string; readonly source: string };
    readonly folder?: IWorkspaceFolder | null;
    readonly detail?: string;
    readonly dependencies?: ITaskDependencies;
    readonly hide?: boolean;
    readonly definition?: Readonly<Record<string, unknown>>;
    readonly problemMatchers?: readonly TaskProblemMatcher[];
    readonly group?: ITaskGroup;
}

export function makeTask(options: ITaskFixtureOptions = {}): ITask {
    const label = options.label ?? "build";
    const folder = options.folder === null ? undefined : (options.folder ?? TASK_FOLDER);
    const runtime = options.command?.runtime ?? "shell";
    const command: ICommandConfiguration = {
        runtime,
        ...(runtime === "custom" ? {} : { name: `echo ${label}`, args: [] }),
        ...options.command,
        presentation: { ...DEFAULT_PRESENTATION, ...options.presentation },
    };
    const extension = options.extension;
    // Key computed as upstream does: commands taking a definition argument find the task by it.
    // Without a schema nothing is reported; a report would mean a broken fixture.
    const keyed =
        extension === undefined
            ? undefined
            : createTaskIdentifier({ type: extension.type, ...options.definition }, undefined, expect.unreachable);
    const id =
        keyed === undefined || extension === undefined
            ? `$core.${label}`
            : contributedTaskId(extension.extensionId, keyed, folder === undefined ? 2 : { folder: folder.uri.fsPath });
    return {
        _id: id,
        _label: extension === undefined ? label : `${extension.source}: ${label}`,
        name: label,
        type: extension?.type ?? runtime,
        source:
            extension === undefined
                ? folderTaskSource(folder ?? TASK_FOLDER)
                : {
                      kind: "extension",
                      label: extension.source,
                      extensionId: extension.extensionId,
                      scope: folder === undefined ? "workspace" : "folder",
                      folder,
                  },
        definition: keyed ?? { type: runtime, _key: id, ...options.definition },
        command,
        isBackground: options.isBackground ?? false,
        ...(options.detail !== undefined ? { detail: options.detail } : {}),
        ...(options.hide !== undefined ? { hide: options.hide } : {}),
        ...options.dependencies,
        ...(options.group !== undefined ? { group: options.group } : {}),
        problemMatchers: options.problemMatchers ?? [],
        hasDefinedMatchers: options.problemMatchers !== undefined,
        runOptions: { ...DEFAULT_RUN_OPTIONS, ...options.runOptions },
    };
}

export function taskVariables(overrides: Partial<IVariableResolveContext> = {}): IVariableResolveContext {
    return {
        folderPath: TASK_FOLDER.uri.fsPath,
        getFolderPath: (name) => (name === TASK_FOLDER.name ? TASK_FOLDER.uri.fsPath : undefined),
        workspaceFolderCount: 1,
        filePath: undefined,
        fileFolderPath: undefined,
        lineNumber: undefined,
        columnNumber: undefined,
        getSelectedText: () => undefined,
        env: {},
        userHome: "/home/u",
        cwd: "/cwd",
        execPath: undefined,
        execInstallFolder: undefined,
        getConfiguration: () => undefined,
        getExtensionLocation: () => undefined,
        ...overrides,
    };
}

/** A run context that resolves the variables without interaction. */
export function taskRunContext(
    overrides: Partial<IVariableResolveContext> = {},
    context: Partial<ITaskRunContext> = {},
): ITaskRunContext {
    const variables = taskVariables(overrides);
    return {
        platform: "linux",
        resolve: (value) => resolveVariables(value, () => variables),
        folder: TASK_FOLDER,
        qualifyFolder: false,
        ...context,
    };
}
