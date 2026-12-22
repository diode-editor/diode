import { equals } from "../../../../base/common/arrays.ts";
import { ResourceQueue } from "../../../../base/common/async.ts";
import { Disposable, MutableDisposable } from "../../../../base/common/lifecycle.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { type IFileService, IFileServiceDIToken } from "../../../../platform/files/common/files.ts";
import type { IFileWatcher } from "../../../../platform/files/common/iFileWatcher.ts";
import { IFileWatcherDIToken } from "../../../../platform/files/common/iFileWatcherDIToken.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { IWorkspaceContextService } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import {
    type IWorkspaceFileContents,
    parseWorkspaceFile,
    WorkspaceFileError,
} from "../../../../platform/workspace/common/workspaceFile.ts";
import {
    addStoredFolder,
    isSameFolder,
    removeStoredFolders,
} from "../../../../platform/workspace/common/workspaceFileFolders.ts";
import type { IWorkbenchContribution } from "../../../common/iWorkbenchContribution.ts";
import type { NotificationService } from "../../notification/browser/notificationService.ts";
import { NotificationServiceDIToken } from "../../notification/browser/notificationService.ts";

/** Implemented by `WorkbenchComponent`: the folders of the open `.code-workspace` changed, the window stays. */
export interface IWorkspaceFoldersTarget {
    updateWorkspaceFolders(filePath: string, contents: IWorkspaceFileContents): void;
}

export const WorkspaceFoldersTargetDIToken = token<IWorkspaceFoldersTarget>("WorkspaceFoldersTarget");

export const WorkspaceEditingServiceDIToken = token<WorkspaceEditingService>("WorkspaceEditingService");

/** Upstream `JSONEditingErrorCode.ERROR_INVALID_FILE` of `AbstractWorkspaceEditingService.handleWorkspaceConfigurationEditingError`. */
const INVALID_FILE_ERROR =
    "Unable to write into workspace configuration file. Please open the file to correct errors/warnings in it and try again.";

/**
 * Upstream `IWorkspaceEditingService` for an open `.code-workspace`, plus the part of `WorkspaceService` that follows
 * the file: a command only writes it, and the window takes its folders from what is on disk, so a command and an edit by
 * hand go one way. While the file cannot be parsed the folders stay as they were.
 */
export class WorkspaceEditingService extends Disposable implements IWorkbenchContribution {
    public static dependencies = [
        IWorkspaceContextServiceDIToken,
        IFileServiceDIToken,
        IFileWatcherDIToken,
        IConfigurationServiceDIToken,
        NotificationServiceDIToken,
        CommandRegistryDIToken,
        WorkspaceFoldersTargetDIToken,
    ] as const;

    private readonly watch = this.register(new MutableDisposable());
    private watchedFile: string | undefined;
    /** Edits and rereads of the file must not overlap. */
    private readonly queue = new ResourceQueue();

    public constructor(
        private readonly workspace: IWorkspaceContextService,
        private readonly files: IFileService,
        private readonly fileWatcher: IFileWatcher,
        private readonly configuration: IConfigurationService,
        private readonly notifications: NotificationService,
        private readonly commands: CommandRegistry,
        private readonly target: IWorkspaceFoldersTarget,
    ) {
        super();
        this.watchWorkspaceFile();
        this.register(
            workspace.onDidChangeWorkspaceFolders(() => {
                this.watchWorkspaceFile();
            }),
        );
    }

    /** Appended to the list; a folder that is already there changes nothing. */
    public addFolder(folder: Uri): Promise<void> {
        return this.edit((content, file) => addStoredFolder(content, file, folder.fsPath));
    }

    /** Paths that are not workspace folders are ignored. The last folder may go too: a workspace without folders is still a workspace. */
    public removeFolders(folders: readonly string[]): Promise<void> {
        return this.edit((content, file) => removeStoredFolders(content, file, folders));
    }

    private get workspaceFile(): string | undefined {
        return this.workspace.getWorkspace().configuration?.fsPath;
    }

    private watchWorkspaceFile(): void {
        const file = this.workspaceFile;
        if (file === this.watchedFile) return;
        this.watchedFile = file;
        this.watch.value =
            file === undefined
                ? undefined
                : this.fileWatcher.watchFile(file, () => {
                      // A rejection ends in the queue: nobody asked for this reread, so a half-typed file is not reported.
                      void this.queue.queueFor(file, () => this.applyFile(file));
                  });
    }

    /** Never rejects: a failure is a notification, nobody awaits a menu command. */
    private edit(change: (content: string, file: string) => string): Promise<void> {
        const file = this.workspaceFile;
        if (file === undefined) return Promise.resolve();
        return this.queue.queueFor(file, async () => {
            try {
                const content = await this.read(file);
                const next = change(content, file);
                if (next !== content) await this.files.writeFile(Uri.file(file), new TextEncoder().encode(next));
                await this.applyFile(file);
            } catch (err) {
                this.reportFailure(file, err as Error);
            }
        });
    }

    /** Rejects while the file cannot be read or parsed: the folders stay. */
    private async applyFile(file: string): Promise<void> {
        // Another workspace was opened while the task waited in the queue.
        if (this.workspaceFile !== file) return;
        const contents = parseWorkspaceFile(await this.read(file), file);
        const current = this.workspace.getWorkspace().folders.map(({ name, uri }) => ({ name, path: uri.fsPath }));
        if (equals(contents.folders, current, (a, b) => a.name === b.name && isSameFolder(a.path, b.path))) return;
        // Upstream `onWorkspaceConfigurationChanged`: the settings event goes before the folders event, and one save may
        // change both blocks.
        await this.configuration.reloadConfiguration?.();
        // Or while the settings were being reread.
        if (this.workspaceFile !== file) return;
        // The settings of a new folder are there before anybody hears of the folder.
        await this.configuration.setWorkspace?.(
            contents.folders.map((folder) => folder.path),
            file,
        );
        // Or while those were being read.
        if (this.workspaceFile !== file) return;
        this.target.updateWorkspaceFolders(file, contents);
    }

    private async read(file: string): Promise<string> {
        return new TextDecoder().decode((await this.files.readFile(Uri.file(file))).value);
    }

    private reportFailure(file: string, err: Error): void {
        const invalid = err instanceof WorkspaceFileError;
        const { answered } = this.notifications.show({
            severity: "error",
            message: invalid ? INVALID_FILE_ERROR : err.message,
            modal: false,
            items: invalid ? ["Open Workspace Configuration"] : [],
        });
        // Not awaited: the message may wait for an answer for long.
        void answered.then((choice) => {
            if (choice === 0) this.commands.execute("workbench.openFile", file);
        });
    }
}
