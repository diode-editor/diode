import type { IWireUpdateWorkspaceFolders } from "./wireTypes.ts";

/** Upstream checks already passed in the subprocess. */
export interface IWorkspaceFoldersSink {
    /** Never rejects: the user hears of a failure from the consumer. */
    update(request: IWireUpdateWorkspaceFolders): Promise<void>;
}
