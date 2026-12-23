import { Uri } from "../../../../base/common/uri.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { type IFileService, IFileServiceDIToken } from "../../../../platform/files/common/files.ts";
import type { ServiceAccessor } from "../../../../platform/instantiation/common/diContainer.ts";
import type { IWorkspaceFolder } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { pickWorkspaceFolder } from "../../../browser/actions/workspaceCommands.ts";
import {
    type QuickInputService,
    QuickInputServiceDIToken,
} from "../../../browser/parts/quickinput/quickInputService.ts";
import { EditorServiceDIToken, type IEditorService } from "../../../services/editor/common/editorService.ts";
import {
    type NotificationService,
    NotificationServiceDIToken,
} from "../../../services/notification/browser/notificationService.ts";
import {
    compareTasks,
    folderTaskSource,
    isConfiguredTask,
    type ITask,
    type ITaskConfigEntry,
} from "../common/tasks.ts";
import {
    appendTaskEntry,
    applyTaskTemplate,
    customizationEntryOf,
    isWritableTasksJson,
    type ITasksJsonIndentation,
    positionAt,
    taskEntryRange,
    tasksJsonHasTasks,
} from "../common/tasksJsonEdits.ts";
import { getTaskTemplates, type ITaskTemplate } from "../common/taskTemplates.ts";

import {
    type ITaskQuickPickEntry,
    taskFileOf,
    type TaskService,
    TaskServiceDIToken,
    tasksJsonUri,
} from "./taskService.ts";

export const CONFIGURE_TASK_PLACEHOLDER = "Select a task to configure";
export const CREATE_TASKS_JSON = "Create tasks.json file from template";
export const OPEN_TASKS_JSON = "Open tasks.json file";
export const TASK_TEMPLATE_PLACEHOLDER = "Select a Task Template";

type IConfigureTaskEntry = ITaskQuickPickEntry;

interface IConfigureContext {
    readonly service: TaskService;
    readonly quickInput: QuickInputService;
    readonly configuration: IConfigurationService;
    readonly files: IFileService;
    readonly editors: IEditorService;
    readonly notifications: NotificationService;
}

export async function configureTaskCommand(accessor: ServiceAccessor): Promise<void> {
    const context: IConfigureContext = {
        service: accessor.get(TaskServiceDIToken),
        quickInput: accessor.get(QuickInputServiceDIToken),
        configuration: accessor.get(IConfigurationServiceDIToken),
        files: accessor.get(IFileServiceDIToken),
        editors: accessor.get(EditorServiceDIToken),
        notifications: accessor.get(NotificationServiceDIToken),
    };
    const { service } = context;
    const { folders } = accessor.get(IWorkspaceContextServiceDIToken).getWorkspace();
    const sorted = [...(await service.groupedTasks())].sort(compareTasks);
    const entries: IConfigureTaskEntry[] = service.taskEntries(sorted);
    const needsCreateOrOpen = !sorted.some(isConfiguredTask);
    if (needsCreateOrOpen && folders.length > 0) {
        const texts = await Promise.all(folders.map((folder) => readText(context.files, tasksJsonUri(folder))));
        const exists = texts.some((text) => text !== undefined);
        entries.push({ label: exists ? OPEN_TASKS_JSON : CREATE_TASKS_JSON });
    }
    // A single configured task and nothing else goes straight to it, without a picker (as upstream).
    const entry =
        entries.length === 1 && !needsCreateOrOpen
            ? entries[0]
            : ((await context.quickInput.quickPick({ placeholder: CONFIGURE_TASK_PLACEHOLDER, items: entries })) as
                  | IConfigureTaskEntry
                  | undefined);
    if (entry === undefined) return;
    const { task } = entry;
    if (task?.config !== undefined) {
        await openConfig(context, task.config);
        return;
    }
    // A provider task of no folder and the "Create/Open tasks.json file" row name no file: with several folders the
    // user picks one (upstream does nothing for the task and takes the first folder for the row).
    const folder = task?.source.folder ?? (folders.length > 1 ? await pickWorkspaceFolder(accessor) : folders.at(0));
    if (folder === undefined) return;
    await (task === undefined ? openTaskFile(context, tasksJsonUri(folder)) : customize(context, folder, task));
}

/** No text: the file went away after the tasks were read, and no entry is found in any text. */
async function openConfig(context: IConfigureContext, config: ITaskConfigEntry): Promise<void> {
    const text = await readText(context.files, taskFileOf(config.source));
    // Stryker disable next-line StringLiteral: equivalent: no text has the entry, whatever stands in for it
    await openAtEntry(context, text ?? "", config);
}

async function customize(context: IConfigureContext, folder: IWorkspaceFolder, task: ITask): Promise<void> {
    const uri = tasksJsonUri(folder);
    const text = (await readText(context.files, uri)) ?? "";
    if (!isWritableTasksJson(text)) {
        context.notifications.show({
            severity: "warn",
            message:
                "The current task configuration has errors. Please fix the errors first before customizing a task.",
            modal: false,
            items: [],
        });
        return;
    }
    const appended = appendTaskEntry(text, customizationEntryOf(task), indentationOf(context.configuration, uri));
    if (!(await writeTasksJson(context, uri, appended.text))) return;
    await openAtEntry(context, appended.text, { source: folderTaskSource(folder), index: appended.index });
}

async function openTaskFile(context: IConfigureContext, uri: Uri): Promise<void> {
    const text = await readText(context.files, uri);
    // A broken file is left alone: the user sees it as is.
    if (text === undefined || (!tasksJsonHasTasks(text) && isWritableTasksJson(text))) {
        const template = (await context.quickInput.quickPick({
            placeholder: TASK_TEMPLATE_PLACEHOLDER,
            items: getTaskTemplates(),
        })) as ITaskTemplate | undefined;
        if (template === undefined) return;
        const next = applyTaskTemplate(text ?? "", template.content, indentationOf(context.configuration, uri));
        if (!(await writeTasksJson(context, uri, next))) return;
    }
    await context.editors.openUri(uri);
}

/** An open model with unsaved edits is not overwritten (upstream errors); a clean open one is reloaded right away. */
async function writeTasksJson(context: IConfigureContext, uri: Uri, text: string): Promise<boolean> {
    const model = context.editors.textFileModels.get(uri);
    if (model?.isModified === true) {
        context.notifications.show({
            severity: "error",
            message:
                "Unable to write into tasks configuration file because the file has unsaved changes. Please save it first and then try again.",
            modal: false,
            items: [],
        });
        return false;
    }
    const folder = Uri.joinPath(uri, "..");
    if (!(await context.files.exists(folder))) await context.files.createFolder(folder);
    await context.files.writeFile(uri, new TextEncoder().encode(text));
    model?.revertToDisk();
    return true;
}

async function openAtEntry(context: IConfigureContext, text: string, config: ITaskConfigEntry): Promise<void> {
    const uri = taskFileOf(config.source);
    await context.editors.openUri(uri);
    const range = taskEntryRange(text, config);
    const editor = context.editors.getActiveEditor();
    if (range === undefined || editor?.uri.toString() !== uri.toString()) return;
    const start = positionAt(text, range.start);
    editor.goToPosition(start.line, start.character);
    editor.revealRange({ start, end: positionAt(text, range.end) });
}

function indentationOf(configuration: IConfigurationService, resource: Uri): ITasksJsonIndentation {
    return {
        insertSpaces: configuration.get("editor.insertSpaces", { resource }),
        tabSize: configuration.get("editor.tabSize", { resource }),
    };
}

async function readText(files: IFileService, uri: Uri): Promise<string | undefined> {
    return files.readFile(uri).then(
        (content) => new TextDecoder().decode(content.value),
        () => undefined,
    );
}
