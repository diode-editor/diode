import { getDirectoryLabel } from "../../../base/common/labels.ts";
import type { CommandAction } from "../../../platform/actions/common/commandAction.ts";
import { HIDDEN_FROM_PALETTE } from "../../../platform/actions/common/commandAction.ts";
import type { ServiceAccessor } from "../../../platform/instantiation/common/diContainer.ts";
import type { IWorkspaceFolder } from "../../../platform/workspace/common/iWorkspaceContextService.ts";
import { IWorkspaceContextServiceDIToken } from "../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import type { QuickPickItem } from "../../common/quickPickItem.ts";
import { QuickInputServiceDIToken } from "../parts/quickinput/quickInputService.ts";

/** Asks for a workspace folder, also when there is only one (upstream); `undefined` when cancelled or without folders. */
export async function pickWorkspaceFolder(
    accessor: ServiceAccessor,
    placeholder = "Select workspace folder",
): Promise<IWorkspaceFolder | undefined> {
    const workspace = accessor.get(IWorkspaceContextServiceDIToken);
    const { folders } = workspace.getWorkspace();
    if (folders.length === 0) return undefined;
    const items = folders.map(({ name, uri }): QuickPickItem => {
        const description = getDirectoryLabel(uri, workspace);
        // A folder inside the folder of the same name: the name twice says nothing.
        return { label: name, description: description === name ? undefined : description };
    });
    const picked = await accessor
        .get(QuickInputServiceDIToken)
        .quickPick({ placeholder, items, matchOnDescription: true });
    return folders.find((_, index) => items[index] === picked);
}

/** Internal, as upstream: {@link pickWorkspaceFolder} for a caller that has only the id. */
export const pickWorkspaceFolderAction: CommandAction = {
    id: "_workbench.pickWorkspaceFolder",
    title: "Select workspace folder",
    menus: HIDDEN_FROM_PALETTE,
    run: (accessor) => pickWorkspaceFolder(accessor),
};
