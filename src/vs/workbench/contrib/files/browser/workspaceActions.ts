import * as path from "node:path";

import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";
import { HIDDEN_FROM_PALETTE } from "../../../../platform/actions/common/commandAction.ts";
import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { explorerIsRoot, explorerTargetsArg } from "../../../browser/actions/menuContexts.ts";
import { QuickInputServiceDIToken } from "../../../browser/parts/quickinput/quickInputService.ts";
import type { QuickPickItem } from "../../../common/quickPickItem.ts";
import { FileDialogServiceDIToken } from "../../../services/dialogs/browser/fileDialogService.ts";
import { WorkspaceEditingServiceDIToken } from "../../../services/workspaces/browser/workspaceEditingService.ts";

import { ExplorerServiceDIToken } from "./explorerService.ts";

const ADD_ROOT_FOLDER_COMMAND_ID = "addRootFolder";
const IN_WORKSPACE = "workbenchState == 'workspace'";

/** Upstream's pair: the palette lists `workbench.action.addRootFolder`, the menus run `addRootFolder`. */
export const addRootFolderAction: CommandAction = {
    id: "workbench.action.addRootFolder",
    title: "Workspaces: Add Folder to Workspace...",
    enablement: IN_WORKSPACE,
    run(accessor) {
        return accessor.get(CommandRegistryDIToken).execute(ADD_ROOT_FOLDER_COMMAND_ID);
    },
};

export const addRootFolderCommandAction: CommandAction = {
    id: ADD_ROOT_FOLDER_COMMAND_ID,
    title: "Workspaces: Add Folder to Workspace...",
    shortTitle: "Add Folder to Workspace...",
    enablement: IN_WORKSPACE,
    menus: [
        ...HIDDEN_FROM_PALETTE,
        { menuId: MenuId.MenubarFileMenu, group: "3_workspace", order: 1, when: IN_WORKSPACE },
        { menuId: MenuId.ExplorerContext, group: "2_workspace", order: 10, visible: explorerIsRoot },
    ],
    async run(accessor) {
        const picked = await accessor.get(FileDialogServiceDIToken).showOpenDialog({
            title: "Add Folder to Workspace",
            openLabel: "Add",
            canSelectFiles: false,
            canSelectFolders: true,
        });
        const folder = picked?.at(0);
        if (folder !== undefined) await accessor.get(WorkspaceEditingServiceDIToken).addFolder(folder);
    },
};

export const removeRootFolderPickAction: CommandAction = {
    id: "workbench.action.removeRootFolder",
    title: "Workspaces: Remove Folder from Workspace...",
    enablement: `${IN_WORKSPACE} && workspaceFolderCount != 0`,
    async run(accessor) {
        // Upstream `_workbench.pickWorkspaceFolder`.
        const folders = accessor.get(IWorkspaceContextServiceDIToken).getWorkspace().folders;
        const items = folders.map(
            ({ name, uri }): QuickPickItem => ({ label: name, description: path.dirname(uri.fsPath) }),
        );
        const picked = await accessor
            .get(QuickInputServiceDIToken)
            .quickPick({ placeholder: "Select workspace folder", items });
        if (picked === undefined) return;
        const folder = folders[items.indexOf(picked)];
        await accessor.get(WorkspaceEditingServiceDIToken).removeFolders([folder.uri.fsPath]);
    },
};

/** Of a selection only the workspace folders go; the files on disk and the open tabs stay. */
export const removeRootFolderAction: CommandAction = {
    id: "removeRootFolder",
    title: "Workspaces: Remove Folder from Workspace",
    shortTitle: "Remove Folder from Workspace",
    enablement: IN_WORKSPACE,
    menus: [
        ...HIDDEN_FROM_PALETTE,
        {
            menuId: MenuId.ExplorerContext,
            group: "2_workspace",
            order: 30,
            args: explorerTargetsArg,
            visible: explorerIsRoot,
        },
    ],
    run(accessor, targets: unknown) {
        const explorer = accessor.get(ExplorerServiceDIToken);
        const roots = explorer.getCommandTargets(targets).filter((target) => explorer.isRoot(target));
        return accessor.get(WorkspaceEditingServiceDIToken).removeFolders(roots);
    },
};
