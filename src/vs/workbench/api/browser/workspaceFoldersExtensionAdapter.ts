import { disposableTimeout } from "../../../base/common/async.ts";
import { combinedDisposable, type IDisposable } from "../../../base/common/lifecycle.ts";
import { Uri } from "../../../base/common/uri.ts";
import type { NotificationService } from "../../services/notification/browser/notificationService.ts";
import type { StatusBarService } from "../../services/statusbar/common/statusBarService.ts";
import type { WorkspaceEditingService } from "../../services/workspaces/browser/workspaceEditingService.ts";
import type { IWorkspaceFoldersSink } from "../common/iWorkspaceFoldersSink.ts";
import type { IWireUpdateWorkspaceFolders } from "../common/wireTypes.ts";

const STATUS_HIDE_AFTER_MS = 10_000;

/** Upstream `MainThreadWorkspace.$updateWorkspaceFolders`: the user learns which extension changes the folders. */
export class WorkspaceFoldersExtensionAdapter implements IWorkspaceFoldersSink {
    private status: IDisposable | undefined;

    public constructor(
        private readonly editing: () => Pick<WorkspaceEditingService, "updateFolders">,
        private readonly statusBar: Pick<StatusBarService, "addEntry">,
        private readonly notifications: Pick<NotificationService, "show">,
        private readonly extensionName: (extensionId: string) => string | undefined,
    ) {}

    public async update(request: IWireUpdateWorkspaceFolders): Promise<void> {
        const { extensionId: id, index, deleteCount, foldersToAdd } = request;
        const name = id === null ? "unknown" : (this.extensionName(id) ?? id);
        this.showStatus(statusMessage(name, foldersToAdd.length, deleteCount));
        try {
            await this.editing().updateFolders(
                index,
                deleteCount,
                foldersToAdd.map((folder) => ({ uri: Uri.parse(folder.uri), name: folder.name })),
            );
        } catch (err) {
            this.notifications.show({
                severity: "error",
                message: `Extension '${name}' failed to update workspace folders: ${String(err)}`,
                modal: false,
                items: [],
            });
        }
    }

    /** Upstream `NotificationsStatus.doSetStatusMessage`: last in the bar, a new message replaces the previous one. */
    private showStatus(text: string): void {
        this.status?.dispose();
        const entry = this.statusBar.addEntry({
            id: "status.message",
            name: "Status Message",
            text,
            alignment: "left",
            priority: -Number.MAX_VALUE,
        });
        const timer = disposableTimeout(() => {
            entry.dispose();
        }, STATUS_HIDE_AFTER_MS);
        this.status = combinedDisposable(entry, timer);
    }
}

/** Upstream `getStatusMessage`. */
function statusMessage(extension: string, addCount: number, removeCount: number): string {
    if (removeCount === 0) {
        return addCount === 1
            ? `Extension '${extension}' added 1 folder to the workspace`
            : `Extension '${extension}' added ${String(addCount)} folders to the workspace`;
    }
    if (addCount === 0) {
        return removeCount === 1
            ? `Extension '${extension}' removed 1 folder from the workspace`
            : `Extension '${extension}' removed ${String(removeCount)} folders from the workspace`;
    }
    return `Extension '${extension}' changed folders of the workspace`;
}
