import { matchRelativeGlob } from "../../../../base/common/glob.ts";
import type { Uri } from "../../../../base/common/uri.ts";
import type { IWorkspaceContextService } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { type IConfiguringTask, isSameFolder, type ITask, type ITaskGroup } from "../common/tasks.ts";

import type { TaskService } from "./taskService.ts";

/** One task to run at once (`undefined`: its provider did not give it) or the tasks to choose from. */
export type TaskGroupChoice = { readonly run: ITask | undefined } | { readonly pickFrom: readonly ITask[] };

type GroupedTask = ITask | IConfiguringTask;

/**
 * Upstream's `_runTaskGroupCommand`: the configured task whose `isDefault` glob matches the active file, then the
 * only configured default, then the only default of all tasks, providers' included. The providers are asked only
 * when tasks.json does not decide.
 */
export async function chooseGroupTask(
    service: TaskService,
    workspace: IWorkspaceContextService,
    groupId: string,
    activeFile: Uri | undefined,
): Promise<TaskGroupChoice> {
    const isInGroup = (task: GroupedTask): boolean => groupOf(task).id === groupId;
    const resolve = async (task: GroupedTask): Promise<ITask | undefined> =>
        "customization" in task ? service.resolveConfiguringTask(task) : task;

    const { tasks, configuring } = await service.getWorkspaceConfiguration();
    const configured = [...tasks, ...configuring].filter(isInGroup);

    const isPreferred = defaultRuleFor(workspace, activeFile, configured);
    const preferred = configured.filter(isPreferred);
    if (preferred.length === 1) return { run: await resolve(preferred[0]) };

    const all = (await service.groupedTasks()).filter(isInGroup);
    const defaults = all.filter(isPreferred);
    if (defaults.length === 1) return { run: defaults[0] };
    return { pickFrom: defaults.length > 0 ? defaults : all };
}

/**
 * What Configure Default Build/Test Task marks as the default now: the task whose glob matches the active file, else
 * the one with `isDefault: true`; with several of them there is no current one. Upstream looks for the build one in
 * all groups and takes the test one by any glob.
 */
export function currentDefaultTask(
    workspace: IWorkspaceContextService,
    tasks: readonly ITask[],
    groupId: string,
    activeFile: Uri | undefined,
): ITask | undefined {
    const inGroup = tasks.filter((task) => groupOf(task).id === groupId);
    const defaults = inGroup.filter(defaultRuleFor(workspace, activeFile, inGroup));
    return defaults.length === 1 ? defaults[0] : undefined;
}

/** With a glob among `tasks` that matches the file the globs decide, otherwise `isDefault: true`. */
function defaultRuleFor(
    workspace: IWorkspaceContextService,
    activeFile: Uri | undefined,
    tasks: readonly GroupedTask[],
): (task: GroupedTask) => boolean {
    const matchesFile = (task: GroupedTask): boolean => matchesGlob(workspace, activeFile, task);
    return tasks.some(matchesFile) ? matchesFile : (task) => groupOf(task).isDefault === true;
}

function groupOf(task: GroupedTask): Partial<ITaskGroup> {
    return ("customization" in task ? task.customization.group : task.group) ?? {};
}

/** The globs are relative to the file's folder: they count in the tasks of that folder and of the workspace file. */
function matchesGlob(workspace: IWorkspaceContextService, file: Uri | undefined, task: GroupedTask): boolean {
    const glob = groupOf(task).isDefault;
    if (typeof glob !== "string" || file === undefined) return false;
    const folder = workspace.getWorkspaceFolder(file);
    if (folder === null) return false;
    // Stryker disable next-line OptionalChaining: equivalent: only an entry of tasks.json has a glob, and it has a place
    const own = task.config?.source.folder ?? folder;
    return (
        isSameFolder(own, folder) &&
        matchRelativeGlob({ base: folder.uri.path.toLowerCase(), pattern: glob.toLowerCase() }, file.path.toLowerCase())
    );
}
