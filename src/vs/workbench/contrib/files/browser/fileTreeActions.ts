import { codicon } from "../../../../base/common/codicons.ts";
import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";
import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import { parseKeybinding } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import {
    explorerIsNotRoot,
    explorerPathArg,
    explorerTargetsArg,
    viewMenuVisible,
} from "../../../browser/actions/menuContexts.ts";

import { EXPLORER_VIEW_ID, ExplorerComponentDIToken } from "./explorerComponent.ts";
import { ExplorerServiceDIToken } from "./explorerService.ts";
import { FileOperationsServiceDIToken } from "./fileOperationsService.ts";

/** Inline button in the Explorer header. */
const REFRESH_ICON = codicon("refresh");

export const fileDeleteAction: CommandAction = {
    id: "fileOperations.deleteFile",
    title: "File: Delete",
    shortTitle: "Delete",
    keybinding: parseKeybinding("delete"),
    when: "filesExplorerFocus",
    // Delete is bound to `delete`, but the menu doesn't show the shortcut — suppress it.
    menus: [
        {
            menuId: MenuId.ExplorerContext,
            group: "4_modify",
            order: 20,
            args: explorerTargetsArg,
            shortcut: false,
            visible: explorerIsNotRoot,
        },
    ],
    run(accessor, targets: unknown) {
        accessor
            .get(FileOperationsServiceDIToken)
            .requestDelete(accessor.get(ExplorerServiceDIToken).getCommandTargets(targets));
    },
};

export const fileRenameAction: CommandAction = {
    id: "fileOperations.rename",
    title: "File: Rename",
    shortTitle: "Rename...",
    keybinding: parseKeybinding("f2"),
    // Upstream: F2 on a workspace folder isn't bound; `runRename` refuses it for the menu and the API too.
    when: "filesExplorerFocus && !explorerResourceIsRoot",
    menus: [
        {
            menuId: MenuId.ExplorerContext,
            group: "4_modify",
            order: 10,
            args: explorerPathArg,
            visible: explorerIsNotRoot,
        },
    ],
    run(accessor, filePath: unknown) {
        const target = (filePath as string | undefined) ?? accessor.get(ExplorerServiceDIToken).getSelectedPaths()[0];
        if (target) return accessor.get(FileOperationsServiceDIToken).runRename(target);
    },
};

/** For external changes the live watcher may have missed (network shares, ignored paths). */
export const refreshExplorerAction: CommandAction = {
    id: "workbench.files.action.refreshFilesExplorer",
    title: "File: Refresh Explorer",
    shortTitle: "Refresh Explorer",
    menus: [
        { menuId: MenuId.ExplorerContext, group: "5_refresh", order: 10 },
        {
            menuId: MenuId.ViewTitle,
            group: "navigation",
            order: 30,
            icon: REFRESH_ICON,
            visible: viewMenuVisible(EXPLORER_VIEW_ID),
        },
    ],
    run(accessor) {
        return accessor.get(ExplorerServiceDIToken).refresh();
    },
};

export const fileUndoAction: CommandAction = {
    id: "fileOperations.undo",
    title: "File: Undo",
    keybinding: parseKeybinding("mod+z"),
    when: "filesExplorerFocus",
    run(accessor) {
        accessor.get(FileOperationsServiceDIToken).undoWorkspace();
    },
};

export const fileRedoAction: CommandAction = {
    id: "fileOperations.redo",
    title: "File: Redo",
    keybindings: [parseKeybinding("mod+shift+z"), parseKeybinding("ctrl+y")],
    when: "filesExplorerFocus",
    run(accessor) {
        accessor.get(FileOperationsServiceDIToken).redoWorkspace();
    },
};
