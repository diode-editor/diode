import { describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import { flushMicrotasks } from "../../../../TestUtils/timing.ts";
import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { DocumentRegistry, DocumentSyncTracker } from "./extHostDocuments.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import { ExtensionOwner, type IVscodeHostContext } from "./vscodeHostContext.ts";
import { Uri } from "./vscodeTypes.ts";
import { WorkspaceConfigStore } from "./workspaceConfigStore.ts";
import { ExtHostWorkspaceFolders } from "./workspaceFoldersUpdate.ts";
import { createWorkspaceNamespace } from "./workspaceNamespace.ts";

const A = Uri.file("/ws/a");
const B = Uri.file("/ws/b");
const C = Uri.file("/ws/c");

const wire = (folders: readonly string[]) =>
    folders.map((name, index) => ({ uri: Uri.file(`/ws/${name}`).toString(), name, index }));

/** `file` is an open `.code-workspace`; without it a folder window, or an empty one. */
function makeWorkspace(folders: readonly string[], file?: string) {
    const stub = makeStubRpc();
    const answers: { resolve: () => void; reject: (reason: Error) => void }[] = [];
    stub.responder = (method) =>
        method !== "workspace.updateWorkspaceFolders"
            ? undefined
            : new Promise<null>((resolve, reject) => {
                  answers.push({
                      resolve: () => {
                          resolve(null);
                      },
                      reject,
                  });
              });
    const registry = new DocumentRegistry();
    const owner = new ExtensionOwner();
    const ctx: IVscodeHostContext = {
        rpc: stub.rpc,
        registry,
        documentSync: new DocumentSyncTracker(registry),
        configStore: new WorkspaceConfigStore(),
        disk: createNodeExtHostDisk(),
        owner,
    };
    const workspace = createWorkspaceNamespace(ctx);
    stub.fire("workspace.initialize", { workspaceFolders: wire(folders), workspaceFile: file });
    const sent = (): unknown[] =>
        stub.requests.filter((r) => r.method === "workspace.updateWorkspaceFolders").map((r) => r.params);
    const seen = (): string[] | undefined =>
        workspace.workspaceFolders?.map(({ uri, name, index }) => `${String(index)}:${name}=${uri.fsPath}`);
    const confirm = (next: readonly string[]): void => {
        stub.fire("workspace.foldersChanged", { workspaceFolders: wire(next) });
    };
    return { workspace, owner, sent, seen, confirm, answers };
}

const FILE = "file:///ws/w.code-workspace";
const TAG = "[api:workspace.updateWorkspaceFolders]";

describe("workspace.updateWorkspaceFolders: an accepted call", () => {
    it(`${TAG} true, a request on behalf of the extension, the new list at once`, () => {
        const { workspace, owner, sent, seen } = makeWorkspace(["a", "b"], FILE);
        // This is how golang.go calls it ("Go: Add Package to Workspace"): deleteCount = null.
        const ok = owner.runAs("golang.go", () => workspace.updateWorkspaceFolders(2, null, { uri: C, name: "Web" }));
        expect(ok).toBe(true);
        expect(sent()).toEqual([
            {
                extensionId: "golang.go",
                index: 2,
                deleteCount: 0,
                foldersToAdd: [{ uri: "file:///ws/c", name: "Web" }],
            },
        ]);
        expect(seen()).toEqual(["0:a=/ws/a", "1:b=/ws/b", "2:Web=/ws/c"]);
        expect(workspace.getWorkspaceFolder(Uri.file("/ws/c/x.ts"))?.name).toBe("Web");
    });

    it("insert, replace, rename and remove; a folder without a usable name takes the one of its uri", () => {
        const insert = makeWorkspace(["a", "b"], FILE);
        expect(insert.workspace.updateWorkspaceFolders(0, undefined, { uri: C, name: "" })).toBe(true);
        expect(insert.seen()).toEqual(["0:c=/ws/c", "1:a=/ws/a", "2:b=/ws/b"]);

        const replace = makeWorkspace(["a", "b"], FILE);
        expect(replace.workspace.updateWorkspaceFolders(0, 1, { uri: C, name: 5 as unknown as string })).toBe(true);
        expect(replace.seen()).toEqual(["0:c=/ws/c", "1:b=/ws/b"]);

        const rename = makeWorkspace(["a", "b"], FILE);
        expect(rename.workspace.updateWorkspaceFolders(1, 1, { uri: B, name: "Back" })).toBe(true);
        expect(rename.seen()).toEqual(["0:a=/ws/a", "1:Back=/ws/b"]);

        const swap = makeWorkspace(["a", "b"], FILE);
        expect(swap.workspace.updateWorkspaceFolders(0, 2, { uri: B }, { uri: A })).toBe(true);
        expect(swap.seen()).toEqual(["0:b=/ws/b", "1:a=/ws/a"]);

        const remove = makeWorkspace(["a", "b"], FILE);
        expect(remove.workspace.updateWorkspaceFolders(1, 1)).toBe(true);
        expect(remove.sent()).toEqual([{ extensionId: null, index: 1, deleteCount: 1, foldersToAdd: [] }]);
        expect(remove.seen()).toEqual(["0:a=/ws/a"]);
    });

    it("a folder window: the only folder may go, the list is empty then", () => {
        const { workspace, seen } = makeWorkspace(["a"]);
        expect(workspace.updateWorkspaceFolders(0, 1)).toBe(true);
        expect(seen()).toEqual([]);
    });

    it("an empty window: true, but no list until the window is in a workspace, and no second call either", () => {
        const { workspace, sent } = makeWorkspace([]);
        expect(workspace.updateWorkspaceFolders(0, 0, { uri: A })).toBe(true);
        expect(sent()).toHaveLength(1);
        expect(workspace.workspaceFolders).toBeUndefined();
        expect(workspace.updateWorkspaceFolders(0, 0, { uri: B })).toBe(false);
    });

    it("repeats and entries without a uri are dropped", () => {
        const { workspace, seen } = makeWorkspace(["a"], FILE);
        const odd = [{ uri: B }, { uri: B, name: "again" }, { uri: "nope" }, {}, null] as unknown as { uri: Uri }[];
        expect(workspace.updateWorkspaceFolders(1, 0, ...odd)).toBe(true);
        expect(seen()).toEqual(["0:a=/ws/a", "1:b=/ws/b"]);
    });
});

describe("workspace.updateWorkspaceFolders: a refused call", () => {
    it.each<[string, unknown, unknown, { uri: Uri; name?: string }[]]>([
        ["a negative index", -1, 0, [{ uri: C }]],
        ["a negative count", 1, -1, [{ uri: C }]],
        ["an index that is not a number", "0", 0, [{ uri: C }]],
        ["a count that is not a number", 0, "1", []],
        ["NaN", NaN, 0, [{ uri: C }]],
        ["nothing to delete or add", 0, 0, []],
        ["only unusable entries", 0, 0, [{ uri: "nope" as unknown as Uri }]],
        ["more to delete than there is", 1, 2, []],
        ["an index past the end", 3, 0, [{ uri: C }]],
        ["a folder that is already there", 2, 0, [{ uri: A }]],
        ["the same folder under the same name", 0, 1, [{ uri: A }]],
    ])(`${TAG} %s: false, no request, the list stays`, (_what, start, deleteCount, add) => {
        const { workspace, sent, seen } = makeWorkspace(["a", "b"], FILE);
        expect(workspace.updateWorkspaceFolders(start as number, deleteCount as number, ...add)).toBe(false);
        expect(sent()).toEqual([]);
        expect(seen()).toEqual(["0:a=/ws/a", "1:b=/ws/b"]);
    });
});

describe("workspace.updateWorkspaceFolders: until the host confirms", () => {
    it(`${TAG} a second call is false; after the event it is true again, and the event names the difference`, () => {
        const { workspace, confirm, seen } = makeWorkspace(["a", "b"], FILE);
        const events = vi.fn();
        workspace.onDidChangeWorkspaceFolders(events);
        const [, b] = workspace.workspaceFolders ?? [];

        expect(workspace.updateWorkspaceFolders(0, 1, { uri: C })).toBe(true);
        expect(workspace.updateWorkspaceFolders(0, 1)).toBe(false);
        const [c, stillB] = workspace.workspaceFolders ?? [];
        expect(stillB).toBe(b);
        expect(events).not.toHaveBeenCalled();

        confirm(["c", "b"]);
        expect(events).toHaveBeenCalledTimes(1);
        const [{ added, removed }] = events.mock.calls[0] as [vscode.WorkspaceFoldersChangeEvent];
        expect(added.map(({ uri, name, index }) => [uri.path, name, index])).toEqual([["/ws/c", "c", 0]]);
        expect(removed.map(({ uri }) => uri.path)).toEqual(["/ws/a"]);
        // The object the extension got from the unconfirmed list stays the folder's object.
        expect(workspace.workspaceFolders?.[0]).toBe(c);
        expect(workspace.updateWorkspaceFolders(0, 1)).toBe(true);
        expect(seen()).toEqual(["0:b=/ws/b"]);
    });

    it("a call from the event handler survives the answer to the first one", async () => {
        const { workspace, confirm, seen, answers } = makeWorkspace(["a"], FILE);
        const results: boolean[] = [];
        const subscription = workspace.onDidChangeWorkspaceFolders(() => {
            subscription.dispose();
            results.push(workspace.updateWorkspaceFolders(2, 0, { uri: C }));
        });
        workspace.updateWorkspaceFolders(1, 0, { uri: B });
        confirm(["a", "b"]);
        answers[0].resolve();
        await flushMicrotasks();
        expect(results).toEqual([true]);
        expect(seen()).toEqual(["0:a=/ws/a", "1:b=/ws/b", "2:c=/ws/c"]);
        expect(workspace.updateWorkspaceFolders(0, 1)).toBe(false);
    });

    it("another set confirmed than asked for: a folder kept after all is neither added nor removed", () => {
        const { workspace, confirm, seen } = makeWorkspace(["a", "b"], FILE);
        const events = vi.fn();
        workspace.onDidChangeWorkspaceFolders(events);
        workspace.updateWorkspaceFolders(0, 1);
        confirm(["a", "b", "c"]);
        expect(events.mock.calls[0]).toEqual([
            { added: [expect.objectContaining({ name: "c", index: 2 })], removed: [] },
        ]);
        expect(seen()).toEqual(["0:a=/ws/a", "1:b=/ws/b", "2:c=/ws/c"]);
    });

    it.each(["resolve", "reject"] as const)(
        `${TAG} an answer without a new set (%s): the old list with its names and indexes is back, the next call works`,
        async (how) => {
            const { workspace, seen, answers } = makeWorkspace(["a", "b"], FILE);
            const before = [...(workspace.workspaceFolders ?? [])];
            const events = vi.fn();
            workspace.onDidChangeWorkspaceFolders(events);
            workspace.updateWorkspaceFolders(0, 2, { uri: B, name: "Back" }, { uri: C });
            expect(seen()).toEqual(["0:Back=/ws/b", "1:c=/ws/c"]);

            answers[0][how](new Error("refused"));
            await flushMicrotasks();
            expect(seen()).toEqual(["0:a=/ws/a", "1:b=/ws/b"]);
            expect(workspace.workspaceFolders).toEqual(before);
            expect(workspace.workspaceFolders?.[1]).toBe(before[1]);
            expect(events).not.toHaveBeenCalled();
            expect(workspace.updateWorkspaceFolders(1, 1)).toBe(true);
        },
    );

    it("an empty window, the host could not: the next call works", async () => {
        const { workspace, answers } = makeWorkspace([]);
        workspace.updateWorkspaceFolders(0, 0, { uri: A });
        answers[0].resolve();
        await flushMicrotasks();
        expect(workspace.workspaceFolders).toBeUndefined();
        expect(workspace.updateWorkspaceFolders(0, 0, { uri: A })).toBe(true);
    });

    it("an empty window has nothing to take back, and becoming one removes the folders", () => {
        const folders = new ExtHostWorkspaceFolders();
        folders.update(0, 0, [{ uri: A }])?.settle();
        expect(folders.current).toBeUndefined();

        folders.accept(wire(["a"]));
        const removed = folders.current;
        expect(folders.accept(undefined)).toEqual({ added: [], removed });
        expect(folders.current).toBeUndefined();
    });
});
