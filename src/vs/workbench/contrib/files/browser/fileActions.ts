import { codicon } from "../../../../base/common/codicons.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";
import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import { type IFileService, IFileServiceDIToken, type IFileStat } from "../../../../platform/files/common/files.ts";
import type { ServiceAccessor } from "../../../../platform/instantiation/common/diContainer.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { parseChord, parseKeybinding } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import {
    hasWorkspaceFileExtension,
    type IWorkspaceFileContents,
    type IWorkspaceFileReader,
    loadWorkspaceFile,
    WORKSPACE_EXTENSION,
    WorkspaceFileError,
} from "../../../../platform/workspace/common/workspaceFile.ts";
import { viewMenuVisible } from "../../../browser/actions/menuContexts.ts";
import { isTextEditorPane, type TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import { QuickInputServiceDIToken } from "../../../browser/parts/quickinput/quickInputService.ts";
import { WorkbenchContextKeysDIToken } from "../../../browser/workbenchContextKeys.ts";
import { DialogServiceDIToken } from "../../../services/dialogs/browser/dialogService.ts";
import { FileDialogServiceDIToken } from "../../../services/dialogs/browser/fileDialogService.ts";
import type { EditorGroup } from "../../../services/editor/browser/editorGroupModel.ts";
import { EditorGroupsServiceDIToken } from "../../../services/editor/common/editorGroupsService.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import { NotificationServiceDIToken } from "../../../services/notification/browser/notificationService.ts";
import type { SaveOutcome } from "../../../services/textfile/common/textFileModel.ts";

import { FileOperationsServiceDIToken } from "./fileOperationsService.ts";
import { OPEN_EDITORS_VIEW_ID } from "./openEditorsView.ts";

const HIDDEN_FROM_PALETTE = { menuId: MenuId.CommandPalette, when: "false" };

/** Implemented by `WorkbenchComponent` (structurally); bound in `Workbench/Modules/WorkbenchModule.ts`. */
export interface IWorkspaceFolderOpener {
    setWorkspaceFolder(dirPath: string): void;
    openWorkspaceFile(filePath: string, contents: IWorkspaceFileContents): void;
}

export const WorkspaceFolderOpenerDIToken = token<IWorkspaceFolderOpener>("WorkspaceFolderOpener");

async function runOpenFile(accessor: ServiceAccessor): Promise<void> {
    const picked = await accessor
        .get(FileDialogServiceDIToken)
        // Without canSelect* the dialog picks files (upstream's `_convertOpenOptions`).
        .showOpenDialog({ title: "Open File" });
    const file = picked?.at(0);
    if (file !== undefined) accessor.get(CommandRegistryDIToken).execute("workbench.openFile", file.fsPath);
}

async function runOpenFolder(accessor: ServiceAccessor): Promise<void> {
    const picked = await accessor
        .get(FileDialogServiceDIToken)
        .showOpenDialog({ title: "Open Folder", canSelectFiles: false, canSelectFolders: true });
    const folder = picked?.at(0);
    if (folder !== undefined) accessor.get(WorkspaceFolderOpenerDIToken).setWorkspaceFolder(folder.fsPath);
}

async function runOpenWorkspace(accessor: ServiceAccessor): Promise<void> {
    const quickInput = accessor.get(QuickInputServiceDIToken);
    const fileOperations = accessor.get(FileOperationsServiceDIToken);
    const files = accessor.get(IFileServiceDIToken);
    const reader: IWorkspaceFileReader = {
        readText: async (filePath) => new TextDecoder().decode((await files.readFile(Uri.file(filePath))).value),
        isDirectory: async (filePath) => (await statOrNull(files, filePath))?.isDirectory === true,
    };
    // `null` means the file can be opened.
    const check = async (filePath: string): Promise<string | null> => {
        if (!hasWorkspaceFileExtension(filePath)) return `Not a workspace file (*.${WORKSPACE_EXTENSION}): ${filePath}`;
        try {
            await loadWorkspaceFile(filePath, reader);
            return null;
        } catch (err) {
            // loadWorkspaceFile fails only with WorkspaceFileError (read and stat are caught inside): its message is the verdict.
            return (err as WorkspaceFileError).message;
        }
    };

    const target = await quickInput.input({
        title: "Open Workspace from File",
        placeholder: `Enter a .${WORKSPACE_EXTENSION} file path`,
        validateInput: async (value) => {
            const resolved = fileOperations.resolveInputPath(value);
            // Empty is not flagged (fresh prompt shows no error); Enter is a no-op.
            return resolved ? check(resolved) : null;
        },
    });
    if (target === undefined) return;
    // An accepted-but-empty value resolves to null → nothing to open.
    const resolved = fileOperations.resolveInputPath(target);
    if (!resolved) return;
    // Read again rather than reuse the validated copy: the open must see the file
    // as it is now (a failure here rejects the command, like any other).
    const contents = await loadWorkspaceFile(resolved, reader);
    accessor.get(WorkspaceFolderOpenerDIToken).openWorkspaceFile(resolved, contents);
}

/** If another process changed the file on disk, the write is blocked by an Overwrite/Cancel dialog, like VS Code's dirty-write protection. */
async function runSave(accessor: ServiceAccessor): Promise<void> {
    // Save the tab: a detached panel (Output) has no file, and `save()` would lead
    // to the Save As dialog on a plain Ctrl+S from the panel.
    const editor = accessor.get(EditorServiceDIToken).getActiveTabEditor();
    if (editor === null) return;
    await saveEditor(accessor, editor);
}

/**
 * Upstream `saveDirtyEditorsOfGroups`: files first, the Ctrl+S way (a file changed on disk asks Overwrite), then the
 * untitled buffers through the service, one Save As at a time — each made active first, Escape stops the rest.
 */
async function saveDirtyEditorsOfGroups(accessor: ServiceAccessor, groups: readonly EditorGroup[]): Promise<void> {
    const editorService = accessor.get(EditorServiceDIToken);
    const untitled: TextEditorPane[] = [];
    for (const editor of editorService.getDirtyEditors(groups)) {
        if (editor.uri.scheme === "untitled") untitled.push(editor);
        else await saveEditor(accessor, editor);
    }
    await editorService.saveUntitledEditors(untitled);
    accessor.get(WorkbenchContextKeysDIToken).update();
}

async function saveEditor(
    accessor: ServiceAccessor,
    editor: TextEditorPane,
    options?: { overwrite?: boolean },
): Promise<void> {
    // Upstream `TextFileEditorModel.save`: a read-only editor writes nothing and asks nothing.
    if (editor.readOnly) return;
    const editorService = accessor.get(EditorServiceDIToken);
    let outcome: SaveOutcome;
    try {
        outcome = await editor.save(options);
    } catch (error) {
        // Upstream `genericSaveError`: the tab stays dirty, the reason is the file service's.
        accessor.get(NotificationServiceDIToken).show({
            severity: "error",
            message: `Failed to save '${editor.label}': ${error instanceof Error ? error.message : String(error)}`,
            modal: false,
            items: [],
        });
        return;
    }
    if (outcome === "no-file") {
        await saveEditorAs(accessor, editor);
        return;
    }
    if (outcome === "conflict") {
        const name = editorService.displayName(editor);
        accessor.get(DialogServiceDIToken).showConfirmDialog(
            {
                title: "Overwrite",
                message: [
                    `The file "${name}" has been changed on disk.`,
                    "Do you want to overwrite the version on disk with your changes?",
                ],
                confirmLabel: "Overwrite",
                cancelLabel: "Cancel",
                defaultButton: "cancel",
            },
            {
                // The same path: a refused write is shown, not lost.
                onConfirm: () => {
                    void saveEditor(accessor, editor, { overwrite: true });
                },
            },
        );
        return;
    }
}

async function runSaveAs(accessor: ServiceAccessor): Promise<void> {
    const editor = accessor.get(EditorServiceDIToken).getActiveTabEditor();
    if (!editor) return;
    await saveEditorAs(accessor, editor);
}

async function saveEditorAs(accessor: ServiceAccessor, editor: TextEditorPane): Promise<void> {
    if (await accessor.get(EditorServiceDIToken).saveAs(editor)) accessor.get(WorkbenchContextKeysDIToken).update();
}

export const fileSaveAction: CommandAction = {
    id: "workbench.action.files.save",
    title: "File: Save",
    shortTitle: "Save",
    menus: [{ menuId: MenuId.MenubarFileMenu, group: "3_save", order: 10 }],
    keybinding: parseKeybinding("mod+s"),
    keybindings: [parseChord("mod+k s")],
    // Returned: `executeCommand` from an extension resolves after the save (and `onDidSaveTextDocument`), as upstream.
    run(accessor) {
        return runSave(accessor);
    },
};

/** No shortcut on Linux, as upstream (Ctrl+K S is Windows-only there); macOS gets Alt+Cmd+S in `macKeybindings.ts`. */
export const fileSaveAllAction: CommandAction = {
    id: "workbench.action.files.saveAll",
    title: "File: Save All",
    shortTitle: "Save All",
    menus: [
        { menuId: MenuId.MenubarFileMenu, group: "3_save", order: 30 },
        {
            menuId: MenuId.ViewTitle,
            group: "navigation",
            order: 20,
            icon: codicon("save-all"),
            visible: viewMenuVisible(OPEN_EDITORS_VIEW_ID),
        },
    ],
    run(accessor) {
        return saveDirtyEditorsOfGroups(accessor, accessor.get(EditorGroupsServiceDIToken).groups);
    },
};

/** Upstream's id; the Open Editors group row runs it with the group id. Not in the palette, as upstream. */
export const fileSaveAllInGroupAction: CommandAction = {
    id: "workbench.files.action.saveAllInGroup",
    title: "File: Save All in Group",
    menus: [HIDDEN_FROM_PALETTE],
    run(accessor, groupId) {
        const group = accessor.get(EditorGroupsServiceDIToken).groups.find((candidate) => candidate.id === groupId);
        return group === undefined ? undefined : saveDirtyEditorsOfGroups(accessor, [group]);
    },
};

export const newUntitledFileAction: CommandAction = {
    id: "workbench.action.files.newUntitledFile",
    title: "File: New Untitled File",
    shortTitle: "New Untitled File",
    menus: [{ menuId: MenuId.MenubarFileMenu, group: "1_new", order: 10 }],
    keybinding: parseKeybinding("mod+n"),
    run(accessor) {
        accessor.get(EditorServiceDIToken).newUntitled();
        accessor.get(WorkbenchContextKeysDIToken).update();
    },
};

export const fileSaveAsAction: CommandAction = {
    id: "workbench.action.files.saveAs",
    title: "File: Save As...",
    shortTitle: "Save As...",
    menus: [{ menuId: MenuId.MenubarFileMenu, group: "3_save", order: 20 }],
    // Alt in the second part is required: a bare second chord part leaks into the document as a paired
    // keypress (docs/TODO/README.md#клавиатура). Ctrl+Shift+S where the terminal tells Shift apart.
    keybinding: parseChord("ctrl+k alt+s"),
    keybindings: [{ keys: parseKeybinding("mod+shift+s"), when: "tier != 'legacy'" }],
    run(accessor) {
        return runSaveAs(accessor);
    },
};

export const fileOpenAction: CommandAction = {
    id: "workbench.action.files.openFile",
    title: "File: Open File...",
    shortTitle: "Open File...",
    menus: [{ menuId: MenuId.MenubarFileMenu, group: "2_open", order: 10 }],
    keybinding: parseKeybinding("mod+o"),
    run(accessor) {
        return runOpenFile(accessor);
    },
};

export const fileOpenFolderAction: CommandAction = {
    id: "workbench.action.files.openFolder",
    title: "File: Open Folder...",
    shortTitle: "Open Folder...",
    menus: [{ menuId: MenuId.MenubarFileMenu, group: "2_open", order: 20 }],
    keybinding: parseChord("ctrl+k ctrl+o"),
    run(accessor) {
        return runOpenFolder(accessor);
    },
};

export const openWorkspaceAction: CommandAction = {
    id: "workbench.action.openWorkspace",
    title: "File: Open Workspace from File...",
    shortTitle: "Open Workspace from File...",
    menus: [{ menuId: MenuId.MenubarFileMenu, group: "2_open", order: 30 }],
    run: runOpenWorkspace,
};

/**
 * Upstream `REVERT_FILE_COMMAND_ID`: the active tab goes back to the file on disk, dropping unsaved edits without
 * asking (`force: true`). An untitled buffer has nothing to go back to and stays as it is.
 */
export const fileRevertAction: CommandAction = {
    id: "workbench.action.files.revert",
    title: "File: Revert File",
    shortTitle: "Revert File",
    // Before Close Editor in its group, as upstream (order 1 and 2 of `6_close`).
    menus: [{ menuId: MenuId.MenubarFileMenu, group: "5_close", order: 5, enablement: "activeEditorCanRevert" }],
    run(accessor) {
        const pane = accessor.get(EditorGroupsServiceDIToken).activeGroup.activePane;
        if (!isTextEditorPane(pane)) return;
        try {
            pane.revertToDisk();
        } catch (error) {
            // A read failure from `node:fs`: always an `Error`.
            const { message } = error as Error;
            accessor.get(NotificationServiceDIToken).show({
                severity: "error",
                message: `Failed to revert '${pane.label}': ${message}`,
                modal: false,
                items: [],
            });
        }
    },
};

/** Session scope: the flag lives on the editor and never reaches disk or settings. No shortcut, as in VS Code. */
export const toggleActiveEditorReadonlyInSessionAction: CommandAction = {
    id: "workbench.action.files.toggleActiveEditorReadonlyInSession",
    title: "File: Toggle Active Editor Read-only in Session",
    run(accessor) {
        const editor = accessor.get(EditorServiceDIToken).getActiveEditor();
        // A detached panel (Output) is not a tab: its read-only belongs to the feature (upstream's `ActiveEditorCanToggleReadonlyContext`).
        if (editor === null || editor.detached) return;
        editor.readOnly = !editor.readOnly;
        // `editorReadonly` derives from editor state, not focus: it won't recompute by itself.
        accessor.get(WorkbenchContextKeysDIToken).update();
    },
};

/** `null` if the path doesn't exist or is inaccessible. */
async function statOrNull(files: IFileService, fsPath: string): Promise<IFileStat | null> {
    try {
        return await files.stat(Uri.file(fsPath));
    } catch {
        return null;
    }
}
