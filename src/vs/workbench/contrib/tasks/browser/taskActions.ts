import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";
import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { ServiceAccessor } from "../../../../platform/instantiation/common/diContainer.ts";
import { parseChord, parseKeybinding } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { type IProgressOptions, ProgressServiceDIToken } from "../../../../platform/progress/common/progressService.ts";
import { ProductIconServiceDIToken } from "../../../../platform/theme/common/productIconService.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { QuickInputServiceDIToken } from "../../../browser/parts/quickinput/quickInputService.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import type { ITask } from "../common/tasks.ts";

import { configureDefaultTaskCommand, type DefaultTaskGroup } from "./configureDefaultTask.ts";
import { configureTaskCommand } from "./configureTask.ts";
import { chooseGroupTask } from "./taskGroups.ts";
import { pickTaskToRun } from "./taskQuickPick.ts";
import { type TaskService, TaskServiceDIToken } from "./taskService.ts";

export const TERMINAL_MENU_RUN_GROUP = "3_run";
export const TERMINAL_MENU_MANAGE_GROUP = "5_manage";
export const TERMINAL_MENU_CONFIGURE_GROUP = "7_configure";

/** "Management" items are disabled while nothing is running. */
const TASK_RUNNING = "taskRunning";

/** The service already showed the run failure to the user; the command promise does not reject. */
// Stryker disable next-line BlockStatement: equivalent: an empty body also returns undefined
function ignore(): undefined {
    return undefined;
}

/** The command ends at launch, not with the task (a long task would hold the command promise). */
function runInBackground(service: TaskService, task: ITask | undefined): void {
    void service.run(task).catch(ignore);
}

/** Not found: show the picker (with a definition argument, directly at its type's level). */
export async function runTaskCommand(accessor: ServiceAccessor, arg?: unknown): Promise<void> {
    const service = accessor.get(TaskServiceDIToken);
    const pickAndRun = async (type?: string): Promise<void> => {
        const task = await pickTaskToRun(
            service,
            accessor.get(QuickInputServiceDIToken),
            accessor.get(IConfigurationServiceDIToken),
            type,
            accessor.get(ProductIconServiceDIToken),
        );
        // `null` is "Configure a Task" of the empty picker.
        if (task === null) await configureTaskCommand(accessor);
        else if (task !== undefined) runInBackground(service, task);
    };
    const identifier = service.taskIdentifierOf(arg);
    if (identifier === undefined) {
        await pickAndRun();
        return;
    }
    // Stryker disable next-line ConditionalExpression,StringLiteral: equivalent: a label string has no `.type`; check is for types
    const type = typeof identifier === "string" ? undefined : identifier.type;
    const task = service.findTask(await service.groupedTasks(type), identifier);
    if (task === undefined) {
        await pickAndRun(type);
        return;
    }
    runInBackground(service, task);
}

interface ITaskGroupCommand {
    readonly groupId: DefaultTaskGroup;
    readonly fetching: string;
    readonly select: string;
    readonly notFoundConfigure: string;
}

async function runTaskGroupCommand(accessor: ServiceAccessor, command: ITaskGroupCommand): Promise<void> {
    const service = accessor.get(TaskServiceDIToken);
    // Stryker disable next-line StringLiteral: equivalent: ProgressService tells only `view` from the rest
    const progress: IProgressOptions = { location: "window", title: command.fetching };
    const choice = await accessor
        .get(ProgressServiceDIToken)
        .withProgress(progress, () =>
            chooseGroupTask(
                service,
                accessor.get(IWorkspaceContextServiceDIToken),
                command.groupId,
                accessor.get(EditorServiceDIToken).getActiveTabEditor()?.uri,
            ),
        );
    if ("run" in choice) {
        runInBackground(service, choice.run);
        return;
    }
    const entry = await service.pickTask(choice.pickFrom, command.select, { label: command.notFoundConfigure });
    if (entry === undefined) return;
    if (entry.task === undefined) await configureDefaultTaskCommand(accessor, command.groupId);
    else runInBackground(service, entry.task);
}

export const runTaskAction: CommandAction = {
    id: "workbench.action.tasks.runTask",
    title: "Tasks: Run Task",
    menus: [
        { menuId: MenuId.MenubarTerminalMenu, group: TERMINAL_MENU_RUN_GROUP, order: 1, title: "Run Task..." },
        { menuId: MenuId.TerminalNewDropdownContext, group: "4_tasks", order: 1, title: "Run Task..." },
    ],
    run(accessor, arg) {
        return runTaskCommand(accessor, arg);
    },
};

export const runBuildTaskAction: CommandAction = {
    id: "workbench.action.tasks.build",
    title: "Tasks: Run Build Task",
    menus: [
        { menuId: MenuId.MenubarTerminalMenu, group: TERMINAL_MENU_RUN_GROUP, order: 2, title: "Run Build Task..." },
    ],
    // `Ctrl+K B` is Run and Debug, and a legacy terminal does not tell Shift+B from B.
    keybinding: parseChord("ctrl+k alt+b"),
    keybindings: [{ keys: parseKeybinding("mod+shift+b"), when: "tier != 'legacy'" }],
    run(accessor) {
        return runTaskGroupCommand(accessor, {
            groupId: "build",
            fetching: "Fetching build tasks...",
            select: "Select the build task to run",
            notFoundConfigure: "No build task to run found. Configure Build Task...",
        });
    },
};

export const runTestTaskAction: CommandAction = {
    id: "workbench.action.tasks.test",
    title: "Tasks: Run Test Task",
    run(accessor) {
        return runTaskGroupCommand(accessor, {
            groupId: "test",
            fetching: "Fetching test tasks...",
            select: "Select the test task to run",
            notFoundConfigure: "No test task to run found. Configure Tasks...",
        });
    },
};

export const reRunTaskAction: CommandAction = {
    id: "workbench.action.tasks.reRunTask",
    title: "Tasks: Rerun Last Task",
    run(accessor) {
        return accessor.get(TaskServiceDIToken).rerun(() => runTaskCommand(accessor));
    },
};

async function restartTaskCommand(accessor: ServiceAccessor, arg: unknown): Promise<void> {
    const service = accessor.get(TaskServiceDIToken);
    const active = service.getActiveTasks();
    if (active.length === 1) {
        await service.restart(active[0]);
        return;
    }
    const identifier = service.taskIdentifierOf(arg);
    const matching = identifier === undefined ? undefined : service.findTask(active, identifier);
    if (matching !== undefined) {
        await service.restart(matching);
        return;
    }
    const entry = await service.pickTask(active, "Select the task to restart", { label: "No task to restart" });
    if (entry?.task !== undefined) await service.restart(entry.task);
}

export const restartTaskAction: CommandAction = {
    id: "workbench.action.tasks.restartTask",
    title: "Tasks: Restart Running Task",
    menus: [
        {
            menuId: MenuId.MenubarTerminalMenu,
            group: TERMINAL_MENU_MANAGE_GROUP,
            order: 2,
            title: "Restart Running Task...",
            enablement: TASK_RUNNING,
        },
    ],
    run(accessor, arg) {
        return restartTaskCommand(accessor, arg);
    },
};

export const TERMINATE_ALL = "terminateAll";

async function terminateTaskCommand(accessor: ServiceAccessor, arg: unknown): Promise<void> {
    const service = accessor.get(TaskServiceDIToken);
    if (arg === TERMINATE_ALL) {
        await service.terminateAll();
        return;
    }
    const active = service.getActiveTasks();
    const identifier = service.taskIdentifierOf(arg);
    const matching = identifier === undefined ? undefined : service.findTask(active, identifier);
    if (matching !== undefined) {
        await service.terminate(matching);
        return;
    }
    const entry = await service.pickTask(
        active,
        "Select a task to terminate",
        { label: "No task is currently running" },
        { label: "All Running Tasks", id: TERMINATE_ALL },
    );
    if (entry?.id === TERMINATE_ALL) await service.terminateAll();
    else if (entry?.task !== undefined) await service.terminate(entry.task);
}

export const terminateTaskAction: CommandAction = {
    id: "workbench.action.tasks.terminate",
    title: "Tasks: Terminate Task",
    menus: [
        {
            menuId: MenuId.MenubarTerminalMenu,
            group: TERMINAL_MENU_MANAGE_GROUP,
            order: 3,
            title: "Terminate Task...",
            enablement: TASK_RUNNING,
        },
    ],
    run(accessor, arg) {
        return terminateTaskCommand(accessor, arg);
    },
};

export const showTasksAction: CommandAction = {
    id: "workbench.action.tasks.showTasks",
    title: "Tasks: Show Running Tasks",
    menus: [
        {
            menuId: MenuId.MenubarTerminalMenu,
            group: TERMINAL_MENU_MANAGE_GROUP,
            order: 1,
            title: "Show Running Tasks...",
            enablement: TASK_RUNNING,
        },
    ],
    run(accessor) {
        return accessor.get(TaskServiceDIToken).showRunningTasks();
    },
};

export const configureTaskAction: CommandAction = {
    id: "workbench.action.tasks.configureTaskRunner",
    title: "Tasks: Configure Task",
    menus: [
        {
            menuId: MenuId.MenubarTerminalMenu,
            group: TERMINAL_MENU_CONFIGURE_GROUP,
            order: 1,
            title: "Configure Tasks...",
        },
        { menuId: MenuId.TerminalNewDropdownContext, group: "4_tasks", order: 2, title: "Configure Tasks..." },
    ],
    run(accessor) {
        return configureTaskCommand(accessor);
    },
};

export const configureDefaultBuildTaskAction: CommandAction = {
    id: "workbench.action.tasks.configureDefaultBuildTask",
    title: "Tasks: Configure Default Build Task",
    menus: [
        {
            menuId: MenuId.MenubarTerminalMenu,
            group: TERMINAL_MENU_CONFIGURE_GROUP,
            order: 2,
            title: "Configure Default Build Task...",
        },
    ],
    run(accessor) {
        return configureDefaultTaskCommand(accessor, "build");
    },
};

export const configureDefaultTestTaskAction: CommandAction = {
    id: "workbench.action.tasks.configureDefaultTestTask",
    title: "Tasks: Configure Default Test Task",
    run(accessor) {
        return configureDefaultTaskCommand(accessor, "test");
    },
};

export const TASKS_ACTIONS: readonly CommandAction[] = [
    runTaskAction,
    runBuildTaskAction,
    runTestTaskAction,
    reRunTaskAction,
    restartTaskAction,
    terminateTaskAction,
    showTasksAction,
    configureTaskAction,
    configureDefaultBuildTaskAction,
    configureDefaultTestTaskAction,
];
