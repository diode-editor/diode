import type { ITreeDataProvider, ITreeItem } from "@tuidom/elements/tree/iTreeDataProvider";

import { Disposable } from "../../../../base/common/lifecycle.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { IFileService } from "../../../../platform/files/common/files.ts";

import type { FileTreeDataProvider, FileTreeNode } from "./fileTreeDataProvider.ts";

/** A workspace folder as the tree shows it: upstream's root `ExplorerItem`. */
export interface IExplorerRoot {
    readonly path: string;
    /** `IWorkspaceFolder.name`: the row's label. */
    readonly name: string;
}

/** Upstream expands at most this many roots of a workspace without a view state (#176226 there). */
export const INITIALLY_EXPANDED_ROOTS = 5;

/**
 * The explorer's input (upstream `ExplorerView.setTreeInput`): a folder window shows the folder's
 * contents, a workspace window shows its folders as top-level rows. Each root has its own
 * {@link FileTreeDataProvider}, so excludes, watchers and compact chains are counted from that root.
 *
 * With root rows the key carries the root's index: nested roots (`/a` and `/a/b`) list one file twice,
 * and the two rows expand and select independently.
 */
export class ExplorerTreeDataProvider extends Disposable implements ITreeDataProvider<FileTreeNode> {
    public readonly roots: readonly FileTreeDataProvider[];
    /** `null` in a folder window: the root has no row. */
    public readonly rootNodes: readonly FileTreeNode[] | null;
    private readonly unresolved = new Set<number>();

    public onChange?: (element?: FileTreeNode) => void;

    public constructor(
        roots: readonly IExplorerRoot[],
        showRoots: boolean,
        createRoot: (rootPath: string) => FileTreeDataProvider,
        private readonly files: IFileService,
        /** `list.invalidItemForeground`, resolved: upstream `explorerDecorationsProvider` paints an unresolved root with it. */
        private readonly unresolvedColor: () => number | undefined,
    ) {
        super();
        this.rootNodes = showRoots
            ? roots.map((root, index) => ({
                  name: root.name,
                  path: root.path,
                  isDirectory: true,
                  isRoot: true,
                  root: index,
              }))
            : null;
        this.roots = roots.map((root, index) => {
            const provider = this.register(createRoot(root.path));
            // A change of the root folder itself is `undefined` there: here it rereads that root's row.
            provider.onChange = (element) => {
                this.onChange?.(element ? withRoot(element, index) : this.rootNodes?.[index]);
            };
            return provider;
        });
    }

    public getTreeItem(element: FileTreeNode): ITreeItem {
        const item = this.ownerOf(element).getTreeItem(element);
        if (!element.isRoot || !this.unresolved.has(rootOf(element))) return item;
        return { ...item, labelColor: this.unresolvedColor(), badge: "! " };
    }

    public async getChildren(element?: FileTreeNode): Promise<FileTreeNode[]> {
        if (element === undefined && this.rootNodes !== null) {
            await Promise.all(this.rootNodes.map((node) => this.resolveRoot(node)));
            return [...this.rootNodes];
        }
        const index = element ? rootOf(element) : 0;
        // A change of the root folder itself (deleted, moved away) rereads its row: the row's mark follows.
        if (element?.isRoot) await this.resolveRoot(element);
        const children = await this.roots[index].getChildren(element?.isRoot ? undefined : element);
        return children.map((child) => withRoot(child, index));
    }

    public getKey(element: FileTreeNode): string {
        const key = this.ownerOf(element).getKey(element);
        return this.rootNodes === null ? key : `${rootOf(element)}:${key}`;
    }

    /** Keys of every row that shows the path: with nested roots there can be one per root. */
    public keysForPath(filePath: string): string[] {
        if (this.rootNodes === null) return [this.roots[0].keyForPath(filePath)];
        return this.roots.map((root, index) => `${index}:${root.keyForPath(filePath)}`);
    }

    /** The root is watched for its provider's whole life, expanded or not. */
    public watchNode(node: FileTreeNode): void {
        if (!node.isRoot) this.ownerOf(node).watchNode(node);
    }

    public unwatchNode(node: FileTreeNode): void {
        if (!node.isRoot) this.ownerOf(node).unwatchNode(node);
    }

    public resetCompactFolders(): void {
        for (const root of this.roots) root.resetCompactFolders();
    }

    private ownerOf(element: FileTreeNode): FileTreeDataProvider {
        return this.roots[rootOf(element)];
    }

    /**
     * Upstream resolves each root and keeps its error; the row stays, its children are just empty. A
     * `stat`, not a listing: the top level is reread on every decoration change.
     */
    private async resolveRoot(node: FileTreeNode): Promise<void> {
        const index = rootOf(node);
        let isDirectory = false;
        try {
            isDirectory = (await this.files.stat(Uri.file(node.path))).isDirectory;
        } catch {
            // Missing or unreachable: unresolved, like a path that isn't a folder.
        }
        if (isDirectory) this.unresolved.delete(index);
        else this.unresolved.add(index);
    }
}

function rootOf(node: FileTreeNode): number {
    return node.root ?? 0;
}

/** The node object stays the one its provider holds: chains found later are written into it. */
function withRoot(node: FileTreeNode, index: number): FileTreeNode {
    node.root = index;
    return node;
}
