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
    const matchesFile = fileMatcher(workspace, activeFile);
    const isInGroup = (task: GroupedTask): boolean => groupOf(task)?.id === groupId;
    const isDefault = (task: GroupedTask): boolean => groupOf(task)?.isDefault === true;
    const resolve = async (task: GroupedTask): Promise<ITask | undefined> =>
        "customization" in task ? service.resolveConfiguringTask(task) : task;

    const { tasks, configuring } = await service.getWorkspaceConfiguration();
    const configured = [...tasks, ...configuring].filter(isInGroup);

    const matching = configured.filter(matchesFile);
    if (matching.length === 1) return { run: await resolve(matching[0]) };
    const configuredDefaults = matching.length === 0 ? configured.filter(isDefault) : [];
    if (configuredDefaults.length === 1) return { run: await resolve(configuredDefaults[0]) };

    const all = (await service.groupedTasks()).filter(isInGroup);
    if (matching.length > 0) return { pickFrom: all.filter(matchesFile) };
    const defaults = all.filter(isDefault);
    if (defaults.length === 1) return { run: defaults[0] };
    return { pickFrom: defaults.length > 0 ? defaults : all };
}

function groupOf(task: GroupedTask): ITaskGroup | undefined {
    return "customization" in task ? task.customization.group : task.group;
}

/** The globs are relative to the file's folder: they count in the tasks of that folder and of the workspace file. */
function fileMatcher(workspace: IWorkspaceContextService, file: Uri | undefined): (task: GroupedTask) => boolean {
    const folder = file === undefined ? null : workspace.getWorkspaceFolder(file);
    if (file === undefined || folder === null) return () => false;
    const base = folder.uri.path.toLowerCase();
    const path = file.path.toLowerCase();
    return (task) => {
        const glob = groupOf(task)?.isDefault;
        const own = task.config?.source.folder;
        if (typeof glob !== "string" || (own !== undefined && !isSameFolder(own, folder))) return false;
        return matchRelativeGlob({ base, pattern: glob.toLowerCase() }, path);
    };
}
