import * as path from "node:path";

import { equals } from "../../../../base/common/arrays.ts";
import { ResourceQueue } from "../../../../base/common/async.ts";
import { Disposable, MutableDisposable } from "../../../../base/common/lifecycle.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import type { ConfigurationRegistry } from "../../../../platform/configuration/common/configurationRegistry.ts";
import { ConfigurationRegistryDIToken } from "../../../../platform/configuration/common/configurationRegistryDIToken.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import {
    type IEnvironmentService,
    IEnvironmentServiceDIToken,
} from "../../../../platform/environment/common/environment.ts";
import { type IFileService, IFileServiceDIToken } from "../../../../platform/files/common/files.ts";
import type { IFileWatcher } from "../../../../platform/files/common/iFileWatcher.ts";
import { IFileWatcherDIToken } from "../../../../platform/files/common/iFileWatcherDIToken.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { type IStateService, StateServiceDIToken } from "../../../../platform/state/common/iStateService.ts";
import {
    type IUserDataProfilesService,
    IUserDataProfilesServiceDIToken,
    profileWorkspaceKeyOf,
} from "../../../../platform/userDataProfile/common/userDataProfile.ts";
import type {
    IWorkspace,
    IWorkspaceContextService,
} from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import {
    isSamePath,
    isStoredWorkspace,
    isUntitledWorkspaceFile,
    type IWorkspaceFileContents,
    type IWorkspaceFileFolder,
    newUntitledWorkspaceFile,
    parseWorkspaceFile,
    UNTITLED_WORKSPACE_NAME,
    WORKSPACE_EXTENSION,
    WorkspaceFileError,
} from "../../../../platform/workspace/common/workspaceFile.ts";
import {
    createStoredWorkspace,
    type IStoredFoldersUpdate,
    relocateStoredFolders,
    updateStoredFolders,
} from "../../../../platform/workspace/common/workspaceFileFolders.ts";
import { computeWorkspaceId, resolveWorkspaceStorageDir } from "../../../../platform/workspace/common/workspaceId.ts";
import type { IWorkbenchContribution } from "../../../common/iWorkbenchContribution.ts";
import { type DialogService, DialogServiceDIToken } from "../../dialogs/browser/dialogService.ts";
import { FileDialogServiceDIToken, type IFileDialogService } from "../../dialogs/browser/fileDialogService.ts";
import { ExtensionHostStopperDIToken, type IExtensionHostStopper } from "../../extensions/common/extensions.ts";
import {
    type ILastActiveWorkspaceRoot,
    LastActiveWorkspaceRootDIToken,
} from "../../history/browser/lastActiveWorkspaceRoot.ts";
import { type LifecycleService, LifecycleServiceDIToken } from "../../lifecycle/browser/lifecycleService.ts";
import type { NotificationService } from "../../notification/browser/notificationService.ts";
import { NotificationServiceDIToken } from "../../notification/browser/notificationService.ts";
import {
    type IUserDataProfileService,
    IUserDataProfileServiceDIToken,
} from "../../userDataProfile/common/userDataProfile.ts";

/** Implemented by `WorkbenchComponent`: the window stays, its workspace changes. */
export interface IWorkspaceFoldersTarget {
    /** The folders of the open workspace file changed. */
    updateWorkspaceFolders(filePath: string, contents: IWorkspaceFileContents): void;
    /** The window goes on as the window of this workspace file. */
    enterWorkspace(filePath: string, contents: IWorkspaceFileContents): void;
}

export const WorkspaceFoldersTargetDIToken = token<IWorkspaceFoldersTarget>("WorkspaceFoldersTarget");

export const WorkspaceEditingServiceDIToken = token<WorkspaceEditingService>("WorkspaceEditingService");

/** Upstream `JSONEditingErrorCode.ERROR_INVALID_FILE` of `AbstractWorkspaceEditingService.handleWorkspaceConfigurationEditingError`. */
const INVALID_FILE_ERROR =
    "Unable to write into workspace configuration file. Please open the file to correct errors/warnings in it and try again.";

/** Upstream `WORKSPACE_FILTER`; the save dialog appends the extension by it. */
const WORKSPACE_FILTER = [{ name: "Code Workspace", extensions: [WORKSPACE_EXTENSION] }];

/** One queue for the window: a change of the folders may change which file the next one belongs to. */
const QUEUE = "workspace";

/**
 * Upstream `IWorkspaceEditingService`, plus the part of `WorkspaceService` that follows the file of an open workspace: a
 * command only writes it, and the window takes its folders from what is on disk, so a command and an edit by hand go
 * one way. While the file cannot be parsed the folders stay as they were. An empty or a folder window has no file: a
 * change of its folders enters an untitled workspace.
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
        FileDialogServiceDIToken,
        LastActiveWorkspaceRootDIToken,
        IEnvironmentServiceDIToken,
        ConfigurationRegistryDIToken,
        IUserDataProfilesServiceDIToken,
        IUserDataProfileServiceDIToken,
        ExtensionHostStopperDIToken,
        LifecycleServiceDIToken,
        DialogServiceDIToken,
        StateServiceDIToken,
    ] as const;

    private readonly watch = this.register(new MutableDisposable());
    private watchedFile: string | undefined;
    /** Edits, rereads of the file and entries into another one must not overlap. */
    private readonly queue = new ResourceQueue();

    public constructor(
        private readonly workspace: IWorkspaceContextService,
        private readonly files: IFileService,
        private readonly fileWatcher: IFileWatcher,
        private readonly configuration: IConfigurationService,
        private readonly notifications: NotificationService,
        private readonly commands: CommandRegistry,
        private readonly target: IWorkspaceFoldersTarget,
        private readonly fileDialog: IFileDialogService,
        private readonly history: ILastActiveWorkspaceRoot,
        private readonly environment: IEnvironmentService,
        private readonly configurationRegistry: ConfigurationRegistry,
        private readonly profiles: IUserDataProfilesService,
        private readonly profile: IUserDataProfileService,
        private readonly extensionHosts: IExtensionHostStopper,
        lifecycle: Pick<LifecycleService, "registerShutdownVeto" | "when">,
        private readonly dialogs: Pick<DialogService, "askToSave">,
        private readonly state: Pick<IStateService, "discardWorkspace">,
    ) {
        super();
        this.watchWorkspaceFile();
        this.register(
            workspace.onDidChangeWorkspaceFolders(() => {
                this.watchWorkspaceFile();
            }),
        );
        this.register(
            lifecycle.registerShutdownVeto(
                (reason) => {
                    const asks = (reason === "quit" || reason === "load") && this.untitledFile !== undefined;
                    return asks && this.leaveWorkspace().then((left) => !left);
                },
                // The answer deletes the workspace: nobody may keep the window open after it.
                { final: true },
            ),
        );
        void lifecycle.when("eventually").then(() => this.deleteBrokenUntitled());
    }

    /**
     * Upstream `saveUntitledBeforeShutdown`, also before the window itself goes on to another folder or workspace:
     * an untitled workspace is saved or deleted. `false`: the window stays. A saved one is entered on the way, so its
     * tabs and layout are there when it is opened again.
     */
    public async leaveWorkspace(): Promise<boolean> {
        const file = this.untitledFile;
        if (file === undefined) return true;
        const choice = this.configuration.get("window.confirmSaveUntitledWorkspace")
            ? await this.dialogs.askToSave({
                  message: ["Do you want to save your workspace", "configuration as a file?"],
                  detail: ["Save your workspace if you plan to open it again."],
              })
            : "dontSave";
        if (choice === "cancel") return false;
        if (choice === "dontSave") {
            await this.queue.queueFor(QUEUE, () => this.discardUntitled(file));
            return true;
        }
        const target = await this.pickNewWorkspacePath();
        if (target === undefined) return false;
        await this.saveWorkspaceAs(target);
        // A failure has been reported, and the workspace is still untitled.
        return this.untitledFile === undefined;
    }

    /** Appended to the list; a folder that is already there changes nothing. */
    public addFolder(folder: Uri): Promise<void> {
        const added = { path: folder.fsPath, name: path.basename(folder.fsPath) };
        return this.change(() => this.applyFolders({ add: [added] }));
    }

    /** Paths that are not workspace folders are ignored. The last folder may go too: a workspace without folders is still a workspace. */
    public removeFolders(folders: readonly string[]): Promise<void> {
        return this.change(() => this.applyFolders({ remove: folders }));
    }

    /**
     * Upstream `updateFolders`, for extensions. Rejects on a failure: the caller names the extension to the user. As
     * upstream, a file among the folders to add is skipped in an open workspace, a missing folder is not.
     *
     * @param index where the new folders go, and the first of the `deleteCount` folders that go away
     */
    public updateFolders(
        index: number,
        deleteCount: number,
        foldersToAdd: readonly { readonly uri: Uri; readonly name: string }[],
    ): Promise<void> {
        // As the caller sees them now: the queue may hold another change.
        const remove = this.currentFolders()
            .slice(index, index + deleteCount)
            .map((folder) => folder.path);
        return this.queue.queueFor(QUEUE, async () => {
            // Without a trailing separator.
            const add = foldersToAdd.map(({ uri, name }) => ({ path: path.resolve(localPath(uri)), name }));
            await this.applyFolders({
                remove,
                add: this.workspaceFile === undefined ? add : await this.withoutFiles(add),
                index,
            });
        });
    }

    /** Upstream `pickNewWorkspacePath`: `undefined` when cancelled. */
    public pickNewWorkspacePath(): Promise<Uri | undefined> {
        const { configuration, folders, isUntitled } = this.workspace.getWorkspace();
        const folder = this.history.getLastActiveWorkspaceRoot()?.fsPath;
        const name = folders.at(0)?.uri.fsPath ?? "workspace";
        const defaultPath =
            configuration !== undefined && isUntitled !== true
                ? configuration.fsPath
                : path.join(folder ?? this.environment.userHome, `${path.basename(name)}.${WORKSPACE_EXTENSION}`);
        return this.fileDialog.showSaveDialog({
            title: "Save Workspace",
            saveLabel: "Save",
            filters: WORKSPACE_FILTER,
            defaultUri: Uri.file(defaultPath),
        });
    }

    /**
     * Upstream `createAndEnterWorkspace` with a path and `saveAndEnterWorkspace`: the window goes on in the new file, an
     * untitled workspace leaves nothing behind. Saved over itself, a workspace only gets a deleted file back.
     */
    public saveWorkspaceAs(target: Uri): Promise<void> {
        const to = target.fsPath;
        return this.change(async (file) => {
            if (file === undefined) {
                await this.createAndEnter(to, this.currentFolders());
                return;
            }
            if (isSamePath(file, to)) {
                if (await this.files.exists(target)) return;
                await this.write(to, createStoredWorkspace(to, this.currentFolders()));
                return;
            }
            const isUntitled = this.untitledFile !== undefined;
            await this.enter(to, relocateStoredFolders(await this.read(file), file, to, isUntitled));
        });
    }

    private get workspaceFile(): string | undefined {
        return this.workspace.getWorkspace().configuration?.fsPath;
    }

    private get untitledFile(): string | undefined {
        return this.workspace.getWorkspace().isUntitled === true ? this.workspaceFile : undefined;
    }

    /** Everything that could still write to the store of the workspace stops first, or the store would come back. */
    private async discardUntitled(file: string): Promise<void> {
        await this.extensionHosts.stopExtensionHosts();
        this.state.discardWorkspace();
        await this.deleteUntitled(file);
    }

    /**
     * Upstream `WorkspacesManagementMainService.initialize`. A directory without the file stays: another window may be
     * just creating the workspace.
     */
    private async deleteBrokenUntitled(): Promise<void> {
        const home = Uri.file(this.environment.untitledWorkspacesHome);
        const { children } = await this.files.resolve(home).catch(() => ({ children: [] }));
        for (const { resource } of children) {
            const file = path.join(resource.fsPath, UNTITLED_WORKSPACE_NAME);
            const content = await this.read(file).catch(() => undefined);
            if (content !== undefined && !isStoredWorkspace(content)) await this.deleteUntitled(file);
        }
    }

    private currentFolders(): readonly IWorkspaceFileFolder[] {
        return this.workspace.getWorkspace().folders.map(({ name, uri }) => ({ name, path: uri.fsPath }));
    }

    /** In the workspace file; a window that has none enters an untitled workspace with the result. */
    private async applyFolders(update: IStoredFoldersUpdate): Promise<void> {
        const file = this.workspaceFile;
        if (file !== undefined) {
            await this.edit(file, (content) => updateStoredFolders(content, file, update));
            return;
        }
        const { remove, add = [], index = Infinity } = update;
        const current = this.currentFolders();
        const kept = current.filter((folder) => !remove?.some((removed) => isSamePath(removed, folder.path)));
        const added = add.filter((folder) => !kept.some((existing) => isSamePath(existing.path, folder.path)));
        if (added.length === 0 && kept.length === current.length) return;
        await this.enterUntitled(kept.toSpliced(index, 0, ...added));
    }

    private async withoutFiles(folders: readonly IWorkspaceFileFolder[]): Promise<IWorkspaceFileFolder[]> {
        const isFolder = await Promise.all(
            folders.map((folder) =>
                this.files.stat(Uri.file(folder.path)).then(
                    (stat) => stat.isDirectory,
                    () => true,
                ),
            ),
        );
        return folders.filter((_folder, i) => isFolder[i]);
    }

    private async enterUntitled(folders: readonly IWorkspaceFileFolder[]): Promise<void> {
        const file = newUntitledWorkspaceFile(this.environment.untitledWorkspacesHome);
        await this.files.createFolder(Uri.file(path.dirname(file)));
        await this.createAndEnter(file, folders);
    }

    private async createAndEnter(file: string, folders: readonly IWorkspaceFileFolder[]): Promise<void> {
        const absolute = isUntitledWorkspaceFile(file, this.environment.untitledWorkspacesHome);
        const settings = this.workspace.getWorkbenchState() === "folder" ? this.windowSettings() : undefined;
        await this.enter(file, createStoredWorkspace(file, folders, { absolute, settings }));
    }

    /** Upstream `migrateWorkspaceSettings`: the folder's file keeps them, but in a workspace they have no effect there. */
    private windowSettings(): Record<string, unknown> {
        const settings: Record<string, unknown> = {};
        for (const [key, scope] of this.configurationRegistry.getConfigurationScopes()) {
            if (scope !== "window") continue;
            // `undefined` where the folder does not set it: JSON leaves such a key out.
            settings[key] = this.configuration.inspect(key).workspace;
        }
        return settings;
    }

    /**
     * Upstream `enterWorkspace`; a file that cannot be written leaves the window as it was. The extension hosts stop
     * first, so what they store on the way out moves along.
     */
    private async enter(file: string, content: string): Promise<void> {
        await this.write(file, content);
        const untitled = this.untitledFile;
        await this.profiles.setProfileForWorkspace(profileWorkspaceKeyOf(file), this.profile.currentProfile);
        await this.extensionHosts.stopExtensionHosts();
        this.target.enterWorkspace(file, parseWorkspaceFile(content, file));
        if (untitled !== undefined) await this.deleteUntitled(untitled);
    }

    /** Upstream `deleteUntitledWorkspace`, with the store it marks obsolete: nobody can open the workspace again. */
    private async deleteUntitled(file: string): Promise<void> {
        await this.profiles.setProfileForWorkspace(profileWorkspaceKeyOf(file), this.profiles.defaultProfile);
        const store = resolveWorkspaceStorageDir(this.environment.workspaceStorageDir, computeWorkspaceId(file));
        // What is already gone, or cannot be deleted, is no failure of the save.
        await Promise.allSettled(
            [path.dirname(file), store].map((dir) => this.files.del(Uri.file(dir), { recursive: true })),
        );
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
                      void this.queue.queueFor(QUEUE, () => this.applyFile(file));
                  });
    }

    /**
     * A change of the workspace, `file` is `undefined` in a window that has none. Never rejects: a failure is a
     * notification, nobody awaits a menu command.
     */
    private change(run: (file: string | undefined) => Promise<void>): Promise<void> {
        return this.queue.queueFor(QUEUE, async () => {
            const file = this.workspaceFile;
            try {
                await run(file);
            } catch (err) {
                this.reportFailure(file, err as Error);
            }
        });
    }

    private async edit(file: string, change: (content: string) => string): Promise<void> {
        const write = async (): Promise<void> => {
            const content = await this.read(file);
            const next = change(content);
            if (next !== content) await this.write(file, next);
        };
        // The settings of the workspace are in the same file.
        await (this.configuration.queueWrite?.(write) ?? write());
        await this.applyFile(file);
    }

    /** Rejects while the file cannot be read or parsed: the folders stay. */
    private async applyFile(file: string): Promise<void> {
        const contents = parseWorkspaceFile(await this.read(file), file);
        if (equals(contents.folders, this.currentFolders(), (a, b) => a.name === b.name && isSamePath(a.path, b.path)))
            return;
        // Upstream `onWorkspaceConfigurationChanged`: the settings event goes before the folders event, and one save may
        // change both blocks.
        await this.configuration.reloadConfiguration?.();
        // Another workspace was opened while the task waited in the queue or the settings were being reread.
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

    private async write(file: string, content: string): Promise<void> {
        await this.files.writeFile(Uri.file(file), new TextEncoder().encode(content), { atomic: true });
    }

    private reportFailure(file: string | undefined, err: Error): void {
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

/** Deviation: upstream's workspace takes a folder of any file system, ours only local ones. */
function localPath(folder: Uri): string {
    if (folder.scheme !== "file") throw new Error(`Only local folders can be added, not ${folder.toString()}`);
    return folder.fsPath;
}
