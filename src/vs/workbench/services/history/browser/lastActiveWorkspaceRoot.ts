import type { Uri } from "../../../../base/common/uri.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";

/**
 * The one member of upstream `IHistoryService` that the editor service and the file dialogs need: the history itself
 * depends on the editor service, so they get it through a token of its own, resolved on the first call.
 */
export interface ILastActiveWorkspaceRoot {
    /** The workspace folder of the last active file, else the first one; `undefined` without folders. */
    getLastActiveWorkspaceRoot(): Uri | undefined;
}

// Stryker disable next-line StringLiteral: token() returns a new Token and dependency resolution goes by reference to it; the string inside is only a debug label
export const LastActiveWorkspaceRootDIToken = token<ILastActiveWorkspaceRoot>("LastActiveWorkspaceRoot");
