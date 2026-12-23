import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";

import {
    firstCompressedFolderAction,
    lastCompressedFolderAction,
    nextCompressedFolderAction,
    previousCompressedFolderAction,
} from "./compressedFolderActions.ts";
import {
    fileOpenAction,
    fileOpenFolderAction,
    fileRevertAction,
    fileSaveAction,
    fileSaveAllAction,
    fileSaveAllInGroupAction,
    fileSaveAsAction,
    newUntitledFileAction,
    openWorkspaceAction,
    toggleActiveEditorReadonlyInSessionAction,
} from "./fileActions.ts";
import {
    fileDeleteAction,
    fileRedoAction,
    fileRenameAction,
    fileUndoAction,
    refreshExplorerAction,
} from "./fileTreeActions.ts";
import {
    fileCopyAction,
    fileCopyPathAction,
    fileCopyRelativePathAction,
    fileCutAction,
    filePasteAction,
} from "./fileTreeClipboardActions.ts";
import { explorerNewFileAction, explorerNewFolderAction } from "./fileTreeCreateActions.ts";
import {
    addRootFolderAction,
    addRootFolderCommandAction,
    closeWorkspaceAction,
    openWorkspaceConfigFileAction,
    removeRootFolderAction,
    removeRootFolderPickAction,
    saveWorkspaceAsAction,
} from "./workspaceActions.ts";

export const FILES_ACTIONS: readonly CommandAction[] = [
    fileSaveAction,
    fileSaveAsAction,
    fileSaveAllAction,
    fileSaveAllInGroupAction,
    fileRevertAction,
    newUntitledFileAction,
    fileOpenAction,
    fileOpenFolderAction,
    openWorkspaceAction,
    addRootFolderAction,
    addRootFolderCommandAction,
    removeRootFolderPickAction,
    removeRootFolderAction,
    saveWorkspaceAsAction,
    closeWorkspaceAction,
    openWorkspaceConfigFileAction,
    toggleActiveEditorReadonlyInSessionAction,
    fileDeleteAction,
    fileRenameAction,
    refreshExplorerAction,
    fileUndoAction,
    fileRedoAction,
    fileCopyAction,
    fileCutAction,
    filePasteAction,
    fileCopyPathAction,
    fileCopyRelativePathAction,
    explorerNewFileAction,
    explorerNewFolderAction,
    previousCompressedFolderAction,
    nextCompressedFolderAction,
    firstCompressedFolderAction,
    lastCompressedFolderAction,
];
