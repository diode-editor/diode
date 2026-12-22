import { DisposableStore, type IDisposable } from "../../../../../base/common/lifecycle.ts";
import type { IWorkspaceFoldersSink } from "../../../../api/common/iWorkspaceFoldersSink.ts";
import type { IExtensionHostContext, IExtensionHostCustomer } from "../../common/extensionHostCustomer.ts";
import { parseWireUpdateWorkspaceFolders } from "../hostWireParsers.ts";

/** upstream `MainThreadWorkspace.$updateWorkspaceFolders`. */
export class WorkspaceFoldersCustomer implements IExtensionHostCustomer {
    public constructor(private readonly sink: IWorkspaceFoldersSink | undefined) {}

    public attach({ rpc }: IExtensionHostContext): IDisposable {
        const store = new DisposableStore();
        store.add(
            rpc.handleRequest("workspace.updateWorkspaceFolders", async (params): Promise<null> => {
                const request = parseWireUpdateWorkspaceFolders(params);
                if (request === null) {
                    throw new Error(
                        "workspace.updateWorkspaceFolders: expected { extensionId, index, deleteCount, foldersToAdd: { uri, name }[] }",
                    );
                }
                await this.sink?.update(request);
                return null;
            }),
        );
        return store;
    }
}
