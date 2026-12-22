import { describe, expect, it } from "vitest";

import { Disposable } from "../../../../base/common/lifecycle.ts";
import type { IFileService } from "../../../../platform/files/common/files.ts";

import { ExplorerTreeDataProvider } from "./explorerTreeDataProvider.ts";
import type { FileTreeDataProvider, FileTreeNode } from "./fileTreeDataProvider.ts";

/** A root's own provider, reduced to what the composite hands down to it. */
class StubRoot extends Disposable {
    public onChange?: (element?: FileTreeNode) => void;
    public readonly watched: string[] = [];
    public readonly unwatched: string[] = [];
    public resets = 0;

    public constructor(public readonly rootPath: string) {
        super();
    }

    public watchNode(node: FileTreeNode): void {
        this.watched.push(node.path);
    }

    public unwatchNode(node: FileTreeNode): void {
        this.unwatched.push(node.path);
    }

    public resetCompactFolders(): void {
        this.resets++;
    }
}

function composite(showRoots: boolean): { provider: ExplorerTreeDataProvider; stubs: StubRoot[] } {
    const stubs: StubRoot[] = [];
    const provider = new ExplorerTreeDataProvider(
        [
            { name: "A", path: "/a" },
            { name: "B", path: "/b" },
        ],
        showRoots,
        (rootPath) => {
            const stub = new StubRoot(rootPath);
            stubs.push(stub);
            return stub as unknown as FileTreeDataProvider;
        },
        {} as IFileService,
        () => undefined,
    );
    return { provider, stubs };
}

describe("ExplorerTreeDataProvider — what it hands down to each root's provider", () => {
    it("a root's change before the tree listens is dropped; after, it rereads that root's row", () => {
        const { provider, stubs } = composite(true);
        expect(() => stubs[1].onChange?.(undefined)).not.toThrow();

        const changed: (FileTreeNode | undefined)[] = [];
        provider.onChange = (element) => changed.push(element);
        stubs[1].onChange?.(undefined);
        const child: FileTreeNode = { name: "x", path: "/b/x", isDirectory: true };
        stubs[1].onChange?.(child);
        expect(changed).toEqual([provider.rootNodes?.[1], { ...child, root: 1 }]);
        provider.dispose();
    });

    it("a root row is never watched or unwatched by expansion: its provider watches the root for its whole life", () => {
        const { provider, stubs } = composite(true);
        const [rootA, rootB] = provider.rootNodes ?? [];
        provider.watchNode(rootB);
        provider.unwatchNode(rootA);
        expect(stubs.flatMap((stub) => [...stub.watched, ...stub.unwatched])).toEqual([]);

        const dir: FileTreeNode = { name: "d", path: "/b/d", isDirectory: true, root: 1 };
        provider.watchNode(dir);
        provider.unwatchNode(dir);
        expect(stubs[1].watched).toEqual(["/b/d"]);
        expect(stubs[1].unwatched).toEqual(["/b/d"]);
        expect(stubs[0].watched).toEqual([]);
        provider.dispose();
    });

    it("a compactFolders change resets the chains of every root", () => {
        const { provider, stubs } = composite(false);
        provider.resetCompactFolders();
        expect(stubs.map((stub) => stub.resets)).toEqual([1, 1]);
        provider.dispose();
    });
});
