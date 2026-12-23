import * as path from "node:path";

import { describe, expect, it } from "vitest";
import type * as vscode from "vscode";

import { createTempWorkspace } from "../../../../TestUtils/TempWorkspace.ts";
import { flushMicrotasks } from "../../../../TestUtils/timing.ts";
import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { DocumentRegistry, DocumentSyncTracker } from "./extHostDocuments.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import { ExtensionOwner, type IVscodeHostContext } from "./vscodeHostContext.ts";
import { RelativePattern, Uri } from "./vscodeTypes.ts";
import { WorkspaceConfigStore } from "./workspaceConfigStore.ts";
import { createWorkspaceNamespace } from "./workspaceNamespace.ts";

type Tree = Record<string, unknown>;

/** The folder layers by the folder's uri; every value is a nested tree, as the host sends it. */
function makeWorkspace(folders: Record<string, Tree>, workspaceLayer: Tree = {}) {
    const stub = makeStubRpc();
    const registry = new DocumentRegistry();
    const ctx: IVscodeHostContext = {
        rpc: stub.rpc,
        registry,
        documentSync: new DocumentSyncTracker(registry),
        configStore: new WorkspaceConfigStore(),
        disk: createNodeExtHostDisk(),
        owner: new ExtensionOwner(),
    };
    const workspace = createWorkspaceNamespace(ctx);
    const configuration = (layers: Record<string, Tree>, workspaceTree = workspaceLayer) => ({
        defaults: {},
        user: {},
        workspace: workspaceTree,
        folders: Object.entries(layers).map(([uri, contents]) => ({ uri, contents })),
    });
    const workspaceFolders = Object.keys(folders).map((uri, index) => ({ uri, name: `f${String(index)}`, index }));
    stub.fire("workspace.initialize", { configuration: configuration(folders), workspaceFolders });
    return { stub, workspace, configuration };
}

const A = "file:///a";
const B = "file:///b";
const tabSize = (size: number): Tree => ({ editor: { tabSize: size } });

describe("WorkspaceNamespace — getConfiguration with the scope of a folder", () => {
    const python = (size: number): Tree => ({ ...tabSize(size), "[python]": tabSize(size * 10) });

    it("[api:workspace.getConfiguration] every kind of ConfigurationScope", () => {
        const { workspace } = makeWorkspace({ [A]: python(2), [B]: python(3) }, python(1));
        const read = (scope?: unknown) =>
            workspace.getConfiguration("editor", scope as vscode.ConfigurationScope).get("tabSize");
        const uri = Uri.parse("file:///b/x.py");

        expect(read(uri)).toBe(3);
        expect(read({ uri, languageId: "python" })).toBe(30);
        expect(read({ uri, languageId: "go" })).toBe(3);
        expect(read(workspace.workspaceFolders?.[0])).toBe(2);
        expect(read({ languageId: "python" })).toBe(10);
        expect(read(null)).toBe(1);
        expect(read()).toBe(1);
        expect(read(Uri.parse("file:///c/x.py"))).toBe(1);
        expect(read(Uri.parse("untitled:/b/x.py"))).toBe(1);
    });

    it("[api:WorkspaceConfiguration.has] [api:WorkspaceConfiguration.inspect] has, inspect and the fields follow the scope", () => {
        const { workspace } = makeWorkspace({ [A]: {}, [B]: tabSize(3) });
        const a = workspace.getConfiguration("editor", Uri.parse(A));
        const b = workspace.getConfiguration("editor", Uri.parse(B));

        expect([a.has("tabSize"), b.has("tabSize")]).toEqual([false, true]);
        expect([a.inspect("tabSize"), b.inspect("tabSize")].map((r) => r?.workspaceFolderValue)).toEqual([
            undefined,
            3,
        ]);
        expect([a.tabSize, b.tabSize]).toEqual([undefined, 3]);
    });

    it("[api:ConfigurationChangeEvent.affectsConfiguration] with a scope — whether its value changed; without one — whether any did", () => {
        const { stub, workspace, configuration } = makeWorkspace({ [A]: python(2), [B]: python(3) }, python(1));
        const events: vscode.ConfigurationChangeEvent[] = [];
        workspace.onDidChangeConfiguration((event) => events.push(event));
        const change = (folders: Record<string, Tree>, workspaceTree?: Tree) => {
            stub.fire("workspace.configurationChanged", {
                configuration: configuration(folders, workspaceTree),
                affectedKeys: ["editor.tabSize", "[python]"],
            });
        };
        change({ [A]: { ...tabSize(5), "[python]": tabSize(20) }, [B]: python(3) });
        change({ [A]: tabSize(5), [B]: python(3) }, tabSize(7));

        const affects = (section: string, scope?: unknown) =>
            events.map((event) => event.affectsConfiguration(section, scope as vscode.ConfigurationScope));
        expect(affects("editor.tabSize")).toEqual([true, true]);
        expect(affects("editor.tabSize", Uri.parse(A))).toEqual([true, false]);
        expect(affects("editor", Uri.parse(A))).toEqual([true, false]);
        expect(affects("editor.tabSize", Uri.parse(B))).toEqual([false, false]);
        expect(affects("editor.tabSize", { uri: Uri.parse(A), languageId: "python" })).toEqual([false, true]);
        // `null` is "no resource", an unknown scope is no scope at all (as upstream).
        expect(affects("editor.tabSize", null)).toEqual([false, true]);
        expect(affects("editor.tabSize", {})).toEqual([true, true]);
        expect(affects("editor.tabSize", { languageId: 5 })).toEqual([true, true]);
        expect(affects("editor.tabSize", { languageId: "" })).toEqual([false, true]);
        // A section is matched by whole segments of its name.
        expect(affects("editor.fontSize")).toEqual([false, false]);
        expect(affects("edit")).toEqual([false, false]);
        expect(affects("editor.fontSize", Uri.parse(A))).toEqual([false, false]);
        expect(affects("[python]", Uri.parse(A))).toEqual([false, true]);
        expect(affects("[python]", Uri.parse(B))).toEqual([false, false]);
    });

    it("[api:workspace.onDidChangeWorkspaceFolders] the settings of the new set come with the folders", () => {
        const { stub, workspace, configuration } = makeWorkspace({ [A]: tabSize(2) });
        const seen: unknown[] = [];
        workspace.onDidChangeWorkspaceFolders(({ added }) => {
            seen.push(
                workspace.getConfiguration("editor", added[0]).get("tabSize"),
                workspace.getConfiguration().get("[go]", added[0]),
            );
        });
        const next = { [A]: tabSize(2), [B]: { ...tabSize(3), "[go]": tabSize(4) } };
        stub.fire("workspace.foldersChanged", {
            configuration: configuration(next),
            settingIds: ["editor"],
            workspaceFolders: Object.keys(next).map((uri, index) => ({ uri, name: uri, index })),
        });
        expect(seen[0]).toBe(3);
        // The ids come along: `editor` is a setting now, so it stays whole.
        expect(workspace.getConfiguration(undefined, Uri.parse(B)).get("[go]")).toEqual({ editor: { tabSize: 4 } });
    });
});

describe("WorkspaceNamespace — the settings event of a new folder", () => {
    it("[api:workspace.onDidChangeConfiguration] fires before the folders event and already sees the folder", () => {
        const { stub, workspace, configuration } = makeWorkspace({ [A]: tabSize(2) });
        const seen: unknown[] = [];
        const count = () => workspace.workspaceFolders?.length;
        workspace.onDidChangeConfiguration((e) => {
            const affects = (uri: string) => e.affectsConfiguration("editor.tabSize", Uri.parse(uri));
            seen.push(["settings", count(), affects(A), affects(B)]);
        });
        workspace.onDidChangeWorkspaceFolders(() => seen.push(["folders", count()]));
        const next = { [A]: tabSize(2), [B]: tabSize(3) };
        const folders = Object.keys(next).map((uri, index) => ({ uri, name: uri, index }));
        const params = { configuration: configuration(next), settingIds: [], workspaceFolders: folders };
        stub.fire("workspace.foldersChanged", { ...params, affectedKeys: ["editor.tabSize"] });
        stub.fire("workspace.foldersChanged", params);
        expect(seen).toEqual([
            ["settings", 2, false, true],
            ["folders", 2],
            ["folders", 2],
        ]);
    });
});

describe("WorkspaceNamespace — its own reads of settings take the folder too", () => {
    it("[api:workspace.findFiles] files.exclude of each folder", async () => {
        const repo = createTempWorkspace({
            prefix: "diode-find-folders-",
            files: { "a/gen/x.ts": "", "b/gen/x.ts": "" },
        });
        try {
            const folder = (name: string) => Uri.file(repo.path(name)).toString();
            const { workspace } = makeWorkspace({
                [folder("a")]: { files: { exclude: { gen: true } } },
                [folder("b")]: {},
            });
            const found = await workspace.findFiles("**/*.ts");
            expect(found.map((uri) => path.relative(repo.dir, uri.fsPath))).toEqual([path.join("b", "gen", "x.ts")]);
        } finally {
            repo.dispose();
        }
    });

    it("[api:workspace.decode] files.encoding of the uri's folder", async () => {
        const { workspace } = makeWorkspace({ [A]: { files: { encoding: "windows1252" } }, [B]: {} });
        const bytes = Uint8Array.from([0xf6]);
        expect(await workspace.decode(bytes, { uri: Uri.parse("file:///a/x.txt") })).toBe("ö");
        expect(await workspace.decode(bytes, { uri: Uri.parse("file:///b/x.txt") })).toBe("\uFFFD");
    });

    it("[api:workspace.createFileSystemWatcher] files.watcherExclude of the folder on a provider", async () => {
        const { workspace } = makeWorkspace({
            "mem:/a": { files: { watcherExclude: { "**/out": true } } },
            "mem:/b": {},
        });
        const excludes: unknown[] = [];
        workspace.registerFileSystemProvider("mem", {
            onDidChangeFile: () => ({ dispose: () => undefined }),
            watch: (_uri: vscode.Uri, options: { excludes: readonly string[] }) => {
                excludes.push(options.excludes);
                return { dispose: () => undefined };
            },
        } as unknown as vscode.FileSystemProvider);
        for (const base of ["mem:/a", "mem:/b"])
            workspace.createFileSystemWatcher(new RelativePattern(Uri.parse(base), "**/*") as vscode.RelativePattern);
        await flushMicrotasks();
        expect(excludes).toEqual([["**/out"], []]);
    });
});
