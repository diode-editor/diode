import type * as vscode from "vscode";

import type { ICancellationToken } from "../../../base/common/cancellation.ts";

import type { IFindFilesRequest } from "./findFiles.ts";

/** OS errors come as `FileSystemError` (`err.code === "FileNotFound"`). */
export type IDiskFileSystem = Pick<
    vscode.FileSystem,
    "stat" | "readFile" | "writeFile" | "createDirectory" | "readDirectory" | "delete" | "rename" | "copy"
>;

export interface IExtHostDisk {
    readonly fs: IDiskFileSystem;
    /** Posix paths relative to `request.base`, files only, in no particular order. Cancelled: what was found so far. */
    findFiles(request: IFindFilesRequest, token: ICancellationToken): Promise<string[]>;
    /** OS errors are passed through as is. */
    readFile(fsPath: string): Promise<Buffer>;
}
