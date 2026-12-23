import { workspaceRootForFile } from "./projectConfig.ts";

/** The subset of `vscode.Uri` a published resource needs. */
export interface IDiagnosticsResource {
    readonly fsPath: string;
    toString(): string;
}

/**
 * typescript-language-server knows nothing of workspace folders: it takes one root at the start, and a file of a folder
 * that left the window stays diagnosed while its tab is open. Here such files lose their diagnostics, and get the last
 * published ones when the folder is back. A file that was never in a folder of the window keeps its own.
 *
 * Deviation: upstream goes on diagnosing an open file of a removed folder.
 */
export class FolderDiagnostics<R extends IDiagnosticsResource, D> {
    private readonly known: Set<string>;
    private folders: readonly string[];
    private readonly latest = new Map<string, { readonly resource: R; readonly diagnostics: D[] }>();

    /** @param known the folders the window had before this process */
    public constructor(folders: readonly string[], known: readonly string[]) {
        this.folders = folders;
        this.known = new Set([...known, ...folders]);
    }

    /** Every folder the window has had. */
    public get knownFolders(): string[] {
        return [...this.known];
    }

    /** What to show of the diagnostics the server published. */
    public publish(resource: R, diagnostics: D[]): D[] {
        // The server publishes an empty list for a closed file: nothing to hide or to give back.
        if (diagnostics.length === 0) this.latest.delete(resource.toString());
        else this.latest.set(resource.toString(), { resource, diagnostics });
        return this.isRemoved(resource) ? [] : diagnostics;
    }

    /** The resources whose folder left or came back, with what to show now. */
    public setFolders(folders: readonly string[]): [R, D[]][] {
        const published = [...this.latest.values()].map((entry) => ({
            ...entry,
            wasRemoved: this.isRemoved(entry.resource),
        }));
        this.folders = folders;
        for (const folder of folders) this.known.add(folder);
        return published
            .filter(({ resource, wasRemoved }) => this.isRemoved(resource) !== wasRemoved)
            .map(({ resource, diagnostics, wasRemoved }) => [resource, wasRemoved ? diagnostics : []]);
    }

    private isRemoved({ fsPath }: R): boolean {
        return (
            workspaceRootForFile(this.folders, fsPath) === undefined &&
            workspaceRootForFile([...this.known], fsPath) !== undefined
        );
    }
}
