import type * as vscode from "vscode";

import { UriUtils } from "../../../base/common/uri.ts";

import { Uri } from "./vscodeTypes.ts";
import type { IWireWorkspaceFolder, IWireWorkspaceFolderToAdd } from "./wireTypes.ts";

/** Mutable: extensions keep the objects, and a folder that stays keeps its object (as upstream). */
export interface IExtHostWorkspaceFolder {
    readonly uri: Uri;
    name: string;
    index: number;
}

/** A change that passed the checks and waits for the host. */
export interface IPendingFoldersUpdate {
    readonly foldersToAdd: readonly IWireWorkspaceFolderToAdd[];
    /** The host has answered: without a new set by now the change did not happen, the confirmed folders are back. */
    settle(): void;
}

/**
 * Upstream `ExtHostWorkspace`, its folders: the set confirmed by the host and, while a change by an extension is on
 * its way there, the set the extension already sees.
 */
export class ExtHostWorkspaceFolders {
    /** The name is kept aside: an unconfirmed set changes it in the shared object. `undefined` is an empty window. */
    private confirmed: readonly { readonly folder: IExtHostWorkspaceFolder; readonly name: string }[] | undefined;
    /** No `folders` in an empty window: they appear once the window has entered a workspace. */
    private pending: { readonly folders: readonly IExtHostWorkspaceFolder[] | undefined } | undefined;

    /** `undefined` is an empty window, a workspace without folders gives an empty list. */
    public get current(): readonly IExtHostWorkspaceFolder[] | undefined {
        return this.pending?.folders ?? this.confirmed?.map(({ folder }) => folder);
    }

    /** What the host says, `undefined` for an empty window. The difference is by uri: a rename or a reorder has none. */
    public accept(data: readonly IWireWorkspaceFolder[] | undefined): vscode.WorkspaceFoldersChangeEvent {
        const previous = (this.confirmed ?? []).map(({ folder }) => folder);
        const folders = reuseFolders(
            (data ?? []).map(({ uri, name }) => ({ uri: Uri.parse(uri), name })),
            // An extension may keep an object of the unconfirmed set too.
            [...previous, ...(this.pending?.folders ?? [])],
        );
        this.confirmed = data && folders.map((folder) => ({ folder, name: folder.name }));
        this.pending = undefined;
        return {
            added: folders.filter((folder) => !previous.includes(folder)),
            removed: previous.filter((folder) => !folders.includes(folder)),
        };
    }

    /** Upstream `updateWorkspaceFolders`; `undefined` means the call is refused. */
    public update(
        index: unknown,
        deleteCount: unknown,
        candidates: readonly { readonly uri: vscode.Uri; readonly name?: string }[],
    ): IPendingFoldersUpdate | undefined {
        if (this.pending !== undefined) return undefined;
        if (!isCount(index) || !isCount(deleteCount)) return undefined;
        const current = this.current ?? [];
        if (index + deleteCount > current.length) return undefined;

        const toAdd: { uri: Uri; name: string }[] = [];
        for (const candidate of candidates) {
            const { uri, name } = (candidate as { uri?: unknown; name?: unknown } | null) ?? {};
            if (!Uri.isUri(uri) || toAdd.some((other) => isSameUri(other.uri, uri))) continue;
            toAdd.push({ uri, name: typeof name === "string" && name ? name : UriUtils.basenameOrAuthority(uri) });
        }
        const next: { readonly uri: Uri; readonly name: string }[] = [...current];
        next.splice(index, deleteCount, ...toAdd);
        if (new Set(next.map(({ uri }) => uri.toString())).size !== next.length) return undefined;
        const isUnchanged =
            next.length === current.length &&
            next.every(({ uri, name }, i) => isSameUri(uri, current[i].uri) && name === current[i].name);
        if (isUnchanged) return undefined;

        const pending = { folders: this.confirmed && reuseFolders(next, current) };
        this.pending = pending;
        return {
            foldersToAdd: toAdd.map(({ uri, name }) => ({ uri: uri.toString(), name })),
            settle: () => {
                // A newer set has come, maybe with the next change of the extension on top of it.
                if (this.pending !== pending) return;
                this.pending = undefined;
                this.confirmed?.forEach(({ folder, name }, i) => Object.assign(folder, { name, index: i }));
            },
        };
    }
}

function reuseFolders(
    folders: readonly { readonly uri: Uri; readonly name: string }[],
    known: readonly IExtHostWorkspaceFolder[],
): IExtHostWorkspaceFolder[] {
    return folders.map(({ uri, name }, index) => {
        const kept = known.find((candidate) => isSameUri(candidate.uri, uri));
        return kept === undefined ? { uri, name, index } : Object.assign(kept, { name, index });
    });
}

function isSameUri(a: Uri, b: Uri): boolean {
    return a.toString() === b.toString();
}

function isCount(value: unknown): value is number {
    return typeof value === "number" && value >= 0;
}
