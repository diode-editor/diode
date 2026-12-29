import type { ServiceAccessor } from "../../../../platform/instantiation/common/diContainer.ts";
import type { IWorkspaceFolder } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { compareTasks, type ITask, type ITaskConfigEntry, type ITaskGroup, qualifiedLabel } from "../common/tasks.ts";
import { setTaskEntryGroup } from "../common/tasksJsonEdits.ts";

import {
    addCustomization,
    configureContextOf,
    configureTaskCommand,
    editTasks,
    folderToWriteIn,
    type IConfigureContext,
    openConfig,
} from "./configureTask.ts";
import { currentDefaultTask } from "./taskGroups.ts";
import type { ITaskQuickPickEntry } from "./taskService.ts";

export type DefaultTaskGroup = "build" | "test";

/** Upstream's `_runConfigureDefaultBuildTask` and `_runConfigureDefaultTestTask`. */
export async function configureDefaultTaskCommand(accessor: ServiceAccessor, groupId: DefaultTaskGroup): Promise<void> {
    const context = configureContextOf(accessor);
    const workspace = accessor.get(IWorkspaceContextServiceDIToken);
    const activeFile = context.editors.getActiveTabEditor()?.uri;
    const tasks = (await context.service.tasks()).sort(compareTasks);
    if (tasks.length === 0) {
        await configureTaskCommand(accessor);
        return;
    }
    const current = currentDefaultTask(workspace, tasks, groupId, activeFile);
    const task = await pickDefaultTask(context, tasks, current, groupId);
    if (task === undefined) return;
    if (task === current && task.config !== undefined) {
        await openConfig(context, task.config);
        return;
    }
    const askFolder = (): Promise<IWorkspaceFolder | undefined> => folderToWriteIn(accessor, task);
    const written = await setGroup(context, task, askFolder, { id: groupId, isDefault: true });
    if (written === undefined) return;
    if (current !== undefined && task !== current) {
        // Before the file is opened: the edit may move the chosen task's entry, where the cursor goes.
        const ownFolder = (): IWorkspaceFolder | undefined =>
            current.source.folder ?? workspace.getWorkspace().folders.at(0);
        await setGroup(context, current, ownFolder, { id: groupId });
    }
    await openConfig(context, written);
}

/** The current default goes first, under a label that says so. */
async function pickDefaultTask(
    context: IConfigureContext,
    tasks: readonly ITask[],
    current: ITask | undefined,
    groupId: DefaultTaskGroup,
): Promise<ITask | undefined> {
    const items = context.service.taskEntries(tasks.filter((task) => task !== current));
    if (current !== undefined) {
        // Only the test one ends with a period in upstream.
        const period = groupId === "test" ? "." : "";
        const label = `${qualifiedLabel(current)} is already marked as the default ${groupId} task${period}`;
        items.unshift({ ...context.service.taskEntryBase(current), label, task: current });
    }
    const placeholder = `Select the task to be used as the default ${groupId} task`;
    const picked = (await context.quickInput.quickPick({ placeholder, items })) as ITaskQuickPickEntry | undefined;
    return picked?.task;
}

/** `folderOf` is asked for a task that has no entry yet; without a folder there is no file to write. */
async function setGroup(
    context: IConfigureContext,
    task: ITask,
    folderOf: () => Promise<IWorkspaceFolder | undefined> | IWorkspaceFolder | undefined,
    group: ITaskGroup,
): Promise<ITaskConfigEntry | undefined> {
    const { config } = task;
    if (config !== undefined) {
        return editTasks(context, config.source, (text) => ({
            text: setTaskEntryGroup(text, config, group),
            index: config.index,
        }));
    }
    const folder = await folderOf();
    return folder === undefined ? undefined : addCustomization(context, { ...task, group }, folder);
}
