import { Disposable } from "../../../../base/common/lifecycle.ts";
import { type CommandRegistry, CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { type ProgressService, ProgressServiceDIToken } from "../../../../platform/progress/common/progressService.ts";
import {
    type IProductIconService,
    NERD_FONT_ICONS,
    ProductIconServiceDIToken,
} from "../../../../platform/theme/common/productIconService.ts";
import {
    type IStatusBarEntryHandle,
    type StatusBarService,
    StatusBarServiceDIToken,
} from "../../../services/statusbar/common/statusBarService.ts";
import type { ITask } from "../common/tasks.ts";

import { type TaskService, TaskServiceDIToken } from "./taskService.ts";

export const TaskStatusBarContributionDIToken = token<TaskStatusBarContribution>("TaskStatusBarContribution");

/** The id under which the status bar menu hides the entry. */
export const RUNNING_TASKS_STATUS_ID = "status.runningTasks";

const SHOW_TASKS_COMMAND_ID = "workbench.action.tasks.showTasks";

/** Upstream shows the progress of these only: without a matcher nothing tells what a build has come to. */
function isMatchedBuild(task: ITask): boolean {
    return task.group?.id === "build" && task.problemMatchers.length > 0;
}

/**
 * The count of running tasks and the "Building..." progress. Upstream counts Active and Inactive events; the task
 * system keeps the open cycles itself, so the progress asks it which tasks are busy.
 */
export class TaskStatusBarContribution extends Disposable {
    public static dependencies = [
        StatusBarServiceDIToken,
        TaskServiceDIToken,
        CommandRegistryDIToken,
        ProgressServiceDIToken,
        ProductIconServiceDIToken,
    ] as const;

    private handle: IStatusBarEntryHandle | null = null;
    /** Ends the shown "Building..." progress. */
    private endBuilding: (() => void) | null = null;

    public constructor(
        private readonly statusBar: StatusBarService,
        private readonly tasks: TaskService,
        private readonly commands: CommandRegistry,
        private readonly progress: ProgressService,
        private readonly icons: IProductIconService = NERD_FONT_ICONS,
    ) {
        super();
        this.register(
            // With no running task there is no segment, and update keeps it that way.
            icons.onDidChange(() => {
                this.update();
            }),
        );
        this.register(
            tasks.onDidStateChange((event) => {
                // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: update is idempotent, "changed" trims extra ones
                if (event.kind === "changed") this.update();
                this.updateBuilding();
            }),
        );
        this.register({
            dispose: () => {
                this.handle?.dispose();
                this.endBuilding?.();
            },
        });
    }

    private updateBuilding(): void {
        const building = this.tasks.getBusyTasks().some(isMatchedBuild);
        if (!building) {
            this.endBuilding?.();
            this.endBuilding = null;
            return;
        }
        if (this.endBuilding !== null) return;
        void this.progress.withProgress(
            // Stryker disable next-line StringLiteral: equivalent for the location: the service takes all but "view" for the window; the title and the command are checked by tests
            { location: "window", title: "Building...", command: SHOW_TASKS_COMMAND_ID },
            () =>
                new Promise<void>((resolve) => {
                    this.endBuilding = resolve;
                }),
        );
    }

    private update(): void {
        const count = this.tasks.getActiveTasks().length;
        if (count === 0) {
            this.handle?.dispose();
            this.handle = null;
            return;
        }
        const text = this.icons.renderCodicons(`$(tools) ${String(count)}`);
        if (this.handle !== null) {
            this.handle.update({ text });
            return;
        }
        this.handle = this.statusBar.addEntry({
            id: RUNNING_TASKS_STATUS_ID,
            name: "Running Tasks",
            text,
            alignment: "left",
            // Next to Problems, as upstream (`location: status.problems, priority 50`).
            priority: 50,
            onClick: () => {
                void this.commands.execute(SHOW_TASKS_COMMAND_ID);
            },
        });
    }
}
