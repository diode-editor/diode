import * as path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { diskFileService } from "../../../../../TestUtils/diskFileService.ts";
import { createTempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { InMemoryFileClipboard } from "../../../../platform/clipboard/common/inMemoryFileClipboard.ts";
import { createConfigurationChangeEvent } from "../../../../platform/configuration/common/configurationChangeEvent.ts";
import type {
    IConfigurationChangeEvent,
    IConfigurationService,
} from "../../../../platform/configuration/common/iConfigurationService.ts";
import { NULL_CONFIGURATION_SERVICE } from "../../../../platform/configuration/common/nullConfigurationService.ts";
import { NULL_TREE_FILE_WATCHER } from "../../../../platform/files/common/iTreeFileWatcher.ts";
import type { LogEntry } from "../../../../platform/log/common/iLogService.ts";
import { NERD_FONT_ICONS } from "../../../../platform/theme/common/productIconService.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import {
    type IDecorationsService,
    type IResourceDecorationChangeEvent,
    NULL_DECORATIONS_SERVICE,
} from "../../../services/decorations/common/decorations.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";
import { ThemeService } from "../../../services/themes/common/themeService.ts";

import { ExplorerService, type IExplorerView } from "./explorerService.ts";
import type { FileTreeNode } from "./fileTreeDataProvider.ts";

function createService(options?: {
    clipboard?: InMemoryFileClipboard;
    configurationService?: IConfigurationService;
    decorations?: IDecorationsService;
    themeService?: ThemeService;
}): ExplorerService {
    return new ExplorerService(
        options?.clipboard ?? new InMemoryFileClipboard(),
        options?.configurationService ?? createTestConfigurationService(),
        diskFileService(),
        NULL_TREE_FILE_WATCHER,
        NERD_FONT_ICONS,
        options?.decorations,
        options?.themeService,
    );
}

function fakeView(overrides?: Partial<IExplorerView>): IExplorerView & {
    refreshCount: number;
    revealed: FileTreeNode[][];
    expanded: string[];
    focused: number;
    cutKeys: Set<string> | null;
} {
    const view = {
        refreshCount: 0,
        revealed: [] as FileTreeNode[][],
        expanded: [] as string[],
        focused: 0,
        cutKeys: null as Set<string> | null,
        refresh: async () => {
            view.refreshCount++;
        },
        expand: async (element: FileTreeNode) => {
            view.expanded.push(element.path);
        },
        expandElements: async (elements: readonly FileTreeNode[]) => {
            view.expanded.push(...elements.map((element) => element.path));
        },
        reveal: async (chain: FileTreeNode[]) => {
            view.revealed.push(chain);
        },
        focus: () => {
            view.focused++;
        },
        getSelectedNode: (): FileTreeNode | null => null,
        getSelectedNodes: (): FileTreeNode[] => [],
        getSegmentIndex: () => 0,
        focusPreviousSegment: () => false,
        focusNextSegment: () => false,
        focusFirstSegment: () => false,
        focusLastSegment: () => false,
        setCutKeys: (keys: Set<string>) => {
            view.cutKeys = keys;
        },
        clearCutKeys: () => {
            view.cutKeys = null;
        },
        ...overrides,
    };
    return view;
}

describe("ExplorerService — operations before the root/tree is assigned", () => {
    it("returns an empty selection and a null paste target without a view", () => {
        const service = createService();

        expect(service.provider).toBeNull();
        expect(service.getSelectedPaths()).toEqual([]);
        expect(service.getPasteTargetDir()).toBeNull();
        expect(() => {
            service.focus();
        }).not.toThrow();
        service.dispose();
    });

    it("refresh() is a no-op before a view is attached", async () => {
        const service = createService();
        await expect(service.refresh()).resolves.toBeUndefined();
        service.dispose();
    });

    it("cut-highlight from the file clipboard is a no-op without a view", () => {
        const clipboard = new InMemoryFileClipboard();
        const service = createService({ clipboard });
        expect(() => {
            clipboard.write(["/x"], "cut");
            clipboard.clear();
        }).not.toThrow();
        service.dispose();
    });
});

describe("ExplorerService — view seam (IExplorerView)", () => {
    it("delegates focus/refresh/selection to the attached view", async () => {
        const service = createService();
        const view = fakeView({
            getSelectedNodes: () => [
                { name: "a.ts", path: "/root/a.ts", isDirectory: false },
                { name: "b", path: "/root/b", isDirectory: true },
            ],
        });
        service.attachView(view);

        service.focus();
        await service.refresh();
        expect(view.focused).toBe(1);
        expect(view.refreshCount).toBe(1);
        expect(service.getSelectedPaths()).toEqual(["/root/a.ts", "/root/b"]);
        service.dispose();
    });

    it("cut-highlight follows the file clipboard: cut sets keys, copy/clear removes them", () => {
        const clipboard = new InMemoryFileClipboard();
        const service = createService({ clipboard });
        const view = fakeView();
        service.attachView(view);

        clipboard.write(["/root/a.ts"], "cut");
        expect(view.cutKeys).toEqual(new Set(["/root/a.ts"]));

        // Copy mode clears the highlight (empty path list → clearCutKeys).
        clipboard.write(["/root/a.ts"], "copy");
        expect(view.cutKeys).toBeNull();

        clipboard.write(["/root/b.ts"], "cut");
        expect(view.cutKeys).toEqual(new Set(["/root/b.ts"]));
        clipboard.clear();
        expect(view.cutKeys).toBeNull();
        service.dispose();
    });

    it("updateWorkspaceRoots before any folder is open shows the roots", () => {
        const service = createService();
        service.updateWorkspaceRoots([{ path: "/w/a", name: "a" }]);
        expect(service.isRoot("/w/a")).toBe(true);
        service.dispose();
    });

    it("isDirectory and isRoot: by the rows the tree has listed and the roots; false without a root", async () => {
        const ws = createTempWorkspace({
            prefix: "diode-explorer-svc-isdir-",
            files: { "a.txt": "", "dir/x.txt": "" },
        });
        const service = createService();
        expect(service.isDirectory(ws.path("dir"))).toBe(false);
        expect(service.isRoot(ws.dir)).toBe(false);
        service.setRootPath(ws.dir);
        await service.provider!.getChildren();
        expect(service.isDirectory(ws.path("dir"))).toBe(true);
        expect(service.isDirectory(ws.path("a.txt"))).toBe(false);
        expect(service.isRoot(ws.dir)).toBe(true);
        expect(service.isRoot(ws.path("dir"))).toBe(false);
        service.dispose();
        ws.dispose();
    });

    it("paste target: directory node → itself, file node → its parent, none → root", () => {
        const ws = createTempWorkspace({ prefix: "diode-explorer-svc-" });
        const service = createService();
        service.setRootPath(ws.dir);

        const view = fakeView();
        service.attachView(view);
        expect(service.getPasteTargetDir()).toBe(ws.dir);

        service.attachView(
            fakeView({ getSelectedNode: () => ({ name: "dir", path: "/root/dir", isDirectory: true }) }),
        );
        expect(service.getPasteTargetDir()).toBe("/root/dir");

        service.attachView(
            fakeView({ getSelectedNode: () => ({ name: "a.ts", path: "/root/dir/a.ts", isDirectory: false }) }),
        );
        expect(service.getPasteTargetDir()).toBe("/root/dir");

        service.dispose();
        ws.dispose();
    });

    it("getSelectedFilePath: file → path, directory and empty tree → null (Open to the Side)", () => {
        const service = createService();

        expect(service.getSelectedFilePath()).toBeNull();

        service.attachView(
            fakeView({ getSelectedNode: () => ({ name: "a.ts", path: "/root/dir/a.ts", isDirectory: false }) }),
        );
        expect(service.getSelectedFilePath()).toBe("/root/dir/a.ts");

        service.attachView(
            fakeView({ getSelectedNode: () => ({ name: "dir", path: "/root/dir", isDirectory: true }) }),
        );
        expect(service.getSelectedFilePath()).toBeNull();

        service.dispose();
    });

    it("revealPath with a tree but no root — false, the tree is untouched", async () => {
        const service = createService();
        const view = fakeView();
        service.attachView(view);

        expect(await service.revealPath("/anything/x.ts")).toBe(false);
        expect(view.expanded).toEqual([]);
        expect(view.revealed).toEqual([]);
        service.dispose();
    });

    it("revealPath builds the ancestor chain and passes it to the view", async () => {
        const ws = createTempWorkspace({ prefix: "diode-explorer-svc-reveal-" });
        const service = createService();
        service.setRootPath(ws.dir);
        const view = fakeView();
        service.attachView(view);

        const target = path.join(ws.dir, "src", "deep", "x.ts");
        expect(await service.revealPath(target)).toBe(true);
        expect(view.revealed).toEqual([
            [
                { name: "src", path: path.join(ws.dir, "src"), isDirectory: true, root: 0 },
                { name: "deep", path: path.join(ws.dir, "src", "deep"), isDirectory: true, root: 0 },
                { name: "x.ts", path: target, isDirectory: false, root: 0 },
            ],
        ]);
        // Ancestors are expanded along the way, before reveal: expansion decides
        // which row comes next (compact chains).
        expect(view.expanded).toEqual([path.join(ws.dir, "src"), path.join(ws.dir, "src", "deep")]);
        service.dispose();
        ws.dispose();
    });

    it("a chain row lagging behind the provider does not stop the descent: reveal reaches the file", async () => {
        // The provider knows the chain pkg → pkg/a → pkg/a/b, but the row from findNode doesn't (`path` is
        // the head), and `expand` of an expanded key won't update it: reveal looped on microtasks.
        const ws = createTempWorkspace({ prefix: "diode-explorer-svc-reveal-stale-" });
        const service = createService();
        service.setRootPath(ws.dir);
        const view = fakeView();
        service.attachView(view);
        const head = path.join(ws.dir, "pkg");
        const chainDirs = [head, path.join(head, "a"), path.join(head, "a", "b")];
        const staleRow: FileTreeNode = { name: "pkg", path: head, isDirectory: true };
        if (!service.provider) throw new Error("provider not created");
        let calls = 0;
        vi.spyOn(service.provider.roots[0], "findNode").mockImplementation((dirPath) => {
            // The regression is an endless loop, not an error: break it so the test fails instead of hanging.
            if (++calls > 100) throw new Error("revealChain makes no progress through the tree");
            return chainDirs.includes(dirPath) ? staleRow : undefined;
        });

        const target = path.join(head, "a", "b", "C.java");
        expect(await service.revealPath(target)).toBe(true);
        // The chain row appears once: no need to expand and select it again.
        expect(view.revealed).toEqual([[staleRow, { name: "C.java", path: target, isDirectory: false, root: 0 }]]);
        expect(view.expanded).toEqual([head]);
        service.dispose();
        ws.dispose();
    });

    it("an expanded compact row sends the descent straight to its last folder, past the intermediate ones", async () => {
        // After expansion the "pkg/a/b" row points at the last folder, while the
        // provider no longer recognizes the intermediate ones (it may have forgotten
        // the chain, the row hasn't yet). Descending one segment at a time would hand
        // the tree rows "pkg/a" and "pkg/a/b" that it doesn't have.
        const ws = createTempWorkspace({ prefix: "diode-explorer-svc-reveal-jump-" });
        const service = createService();
        service.setRootPath(ws.dir);
        const head = path.join(ws.dir, "pkg");
        const last = path.join(head, "a", "b");
        const row: FileTreeNode = { name: "pkg", path: head, isDirectory: true };
        const view = fakeView({
            expand: async (element) => {
                view.expanded.push(element.path);
                if (element === row) {
                    row.name = "b";
                    row.path = last;
                    row.compactParents = [head, path.join(head, "a")];
                }
            },
        });
        service.attachView(view);
        if (!service.provider) throw new Error("provider not created");
        vi.spyOn(service.provider.roots[0], "findNode").mockImplementation((dirPath) =>
            dirPath === head ? row : undefined,
        );

        const target = path.join(last, "C.java");
        expect(await service.revealPath(target)).toBe(true);
        expect(view.revealed).toEqual([[row, { name: "C.java", path: target, isDirectory: false, root: 0 }]]);
        expect(view.expanded).toEqual([head]);
        service.dispose();
        ws.dispose();
    });
});

describe("ExplorerService — autoRevealActiveFile", () => {
    function configWith(autoReveal: boolean | undefined): IConfigurationService {
        return createTestConfigurationService(autoReveal === undefined ? {} : { "explorer.autoReveal": autoReveal });
    }

    it("reveals the active file when explorer.autoReveal is on (default)", async () => {
        const ws = createTempWorkspace({ prefix: "diode-explorer-svc-auto-" });
        const service = createService({ configurationService: configWith(undefined) });
        service.setRootPath(ws.dir);
        const view = fakeView();
        service.attachView(view);

        service.autoRevealActiveFile(path.join(ws.dir, "a.ts"));
        // reveal is async: ancestors are expanded along the way (compact chains).
        await vi.waitFor(() => {
            expect(view.revealed).toHaveLength(1);
        });
        service.dispose();
        ws.dispose();
    });

    it("does nothing when explorer.autoReveal is off", () => {
        const ws = createTempWorkspace({ prefix: "diode-explorer-svc-auto-off-" });
        const service = createService({ configurationService: configWith(false) });
        service.setRootPath(ws.dir);
        const view = fakeView();
        service.attachView(view);

        service.autoRevealActiveFile(path.join(ws.dir, "a.ts"));
        expect(view.revealed).toEqual([]);
        service.dispose();
        ws.dispose();
    });

    it("does nothing without an active file path", () => {
        const ws = createTempWorkspace({ prefix: "diode-explorer-svc-auto-null-" });
        const service = createService();
        service.setRootPath(ws.dir);
        const view = fakeView();
        service.attachView(view);

        service.autoRevealActiveFile(null);
        expect(view.revealed).toEqual([]);
        service.dispose();
        ws.dispose();
    });
});

describe("ExplorerService — files.exclude", () => {
    function emittingConfig(values: Record<string, unknown>): IConfigurationService & {
        set(key: string, value: unknown): void;
    } {
        const listeners: ((event: IConfigurationChangeEvent) => void)[] = [];
        return {
            ...NULL_CONFIGURATION_SERVICE,
            get: (key: string) => values[key] as never,
            onDidChangeConfiguration: (listener: (event: IConfigurationChangeEvent) => void) => {
                listeners.push(listener);
                return {
                    dispose: () => {
                        /* the subscription lives until the end of the test */
                    },
                };
            },
            set: (key: string, value: unknown) => {
                values[key] = value;
                const event = createConfigurationChangeEvent([key]);
                for (const listener of [...listeners]) listener(event);
            },
        };
    }

    it("the tree provider hides entries by the setting's patterns", async () => {
        const ws = createTempWorkspace({ prefix: "diode-explorer-exclude-" });
        ws.writeFile("__pycache__/app.cpython-312.pyc", "");
        ws.writeFile("app.py", "");
        const service = createService({
            configurationService: emittingConfig({ "files.exclude": { "**/__pycache__": true } }),
        });

        service.setRootPath(ws.dir);

        expect((await service.provider?.getChildren())?.map((n) => n.name)).toEqual(["app.py"]);
        service.dispose();
        ws.dispose();
    });

    it("each workspace root is filtered by its own folder's settings", async () => {
        const ws = createTempWorkspace({
            prefix: "diode-explorer-exclude-roots-",
            files: { "a/dist/x.js": "", "a/a.ts": "", "b/dist/x.js": "", "b/b.ts": "" },
        });
        const service = createService({
            configurationService: createTestConfigurationService({}, [
                { uri: Uri.file(ws.path("a")), settings: { "files.exclude": { dist: true } } },
                { uri: Uri.file(ws.path("b")), settings: {} },
            ]),
        });
        service.setWorkspaceRoots([
            { name: "a", path: ws.path("a") },
            { name: "b", path: ws.path("b") },
        ]);

        const roots = await service.provider!.getChildren();
        const names = await Promise.all(
            roots.map(async (root) => (await service.provider!.getChildren(root)).map((node) => node.name)),
        );
        expect(names).toEqual([["a.ts"], ["dist", "b.ts"]]);
        service.dispose();
        ws.dispose();
    });

    it("editing the setting re-reads the tree — no restart", () => {
        const config = emittingConfig({ "files.exclude": { "**/__pycache__": true } });
        const service = createService({ configurationService: config });
        const view = fakeView();
        service.attachView(view);

        config.set("files.exclude", { "**/__pycache__": false });

        expect(view.refreshCount).toBe(1);
        service.dispose();
    });

    it("an unrelated setting does not touch the tree", () => {
        const config = emittingConfig({});
        const service = createService({ configurationService: config });
        const view = fakeView();
        service.attachView(view);

        config.set("editor.tabSize", 2);

        expect(view.refreshCount).toBe(0);
        service.dispose();
    });

    it("explorer.decorations.* redraws the rows, an unrelated setting does not", () => {
        const ws = createTempWorkspace({ prefix: "diode-explorer-deco-settings-" });
        const config = emittingConfig({ "explorer.decorations.colors": true, "explorer.decorations.badges": true });
        const service = createService({ configurationService: config });
        service.setRootPath(ws.dir);
        const view = fakeView();
        service.attachView(view);

        config.set("editor.tabSize", 2);
        expect(view.refreshCount).toBe(0);

        config.set("explorer.decorations.badges", false);
        expect(view.refreshCount).toBe(1);
        config.set("explorer.decorations.colors", false);
        expect(view.refreshCount).toBe(2);
        service.dispose();
        ws.dispose();
    });

    it("a decoration change and a theme change redraw the rows", () => {
        const decorations = new Emitter<IResourceDecorationChangeEvent>();
        const themeService = new ThemeService(WorkbenchTheme.fromThemeFile(darkPlusTheme));
        const service = createService({
            decorations: { ...NULL_DECORATIONS_SERVICE, onDidChangeDecorations: decorations.event },
            themeService,
        });
        const view = fakeView();
        service.attachView(view);

        decorations.fire({ affectsResource: () => true });
        expect(view.refreshCount).toBe(1);
        themeService.setTheme(WorkbenchTheme.fromThemeFile(darkPlusTheme));
        expect(view.refreshCount).toBe(2);

        service.dispose();
        decorations.fire({ affectsResource: () => true });
        expect(view.refreshCount).toBe(2);
    });

    it("without a theme service a decoration keeps its badge and leaves the row's own color", () => {
        const ws = createTempWorkspace({ prefix: "diode-explorer-deco-no-theme-", files: { "a.ts": "" } });
        const service = createService({
            configurationService: emittingConfig({
                "explorer.decorations.colors": true,
                "explorer.decorations.badges": true,
            }),
            decorations: {
                ...NULL_DECORATIONS_SERVICE,
                getDecoration: () => ({ color: "charts.red", badge: "M", tooltip: "" }),
            },
        });
        service.setRootPath(ws.dir);
        const item = service.provider?.getTreeItem({ name: "a.ts", path: ws.path("a.ts"), isDirectory: false });
        expect(item).toMatchObject({ label: "a.ts", badge: "M " });
        expect(item?.labelColor).toBeUndefined();
        service.dispose();
        ws.dispose();
    });
});

describe("ExplorerService — the workspace changes while the tree is being read", () => {
    /** A refresh that ends on `finish()`. */
    function slowView(): { view: ReturnType<typeof fakeView>; finish: () => void } {
        const read = Promise.withResolvers<undefined>();
        return {
            view: fakeView({ refresh: () => read.promise }),
            finish: () => {
                read.resolve(undefined);
            },
        };
    }

    it("the tree is detached (a workspace without folders): the refresh ends quietly", async () => {
        const service = createService();
        const { view, finish } = slowView();
        service.setWorkspaceRoots([{ name: "a", path: "/a" }]);
        service.attachView(view);
        const refreshed = service.refresh();

        service.setWorkspaceRoots([]);
        service.attachView(null);
        finish();

        await expect(refreshed).resolves.toBeUndefined();
        expect(view.expanded).toEqual([]);
        service.dispose();
    });

    it("another tree took over: its roots are expanded by its own refresh, not lost to the old one", async () => {
        const service = createService();
        const { view: old, finish } = slowView();
        service.setWorkspaceRoots([{ name: "a", path: "/a" }]);
        service.attachView(old);
        const refreshed = service.refresh();

        const next = fakeView();
        service.setWorkspaceRoots([{ name: "b", path: "/b" }]);
        service.attachView(next);
        finish();
        await refreshed;
        expect(old.expanded).toEqual([]);

        await service.refresh();
        expect(next.expanded).toEqual(["/b"]);
        service.dispose();
    });
});

describe("ExplorerService — workspace roots", () => {
    it("a refresh expands no row until roots are set, nor in a folder window", async () => {
        const ws = createTempWorkspace({ prefix: "diode-explorer-svc-roots-noexp-", files: { "d/x.txt": "" } });
        const service = createService();
        const view = fakeView();
        service.attachView(view);
        await service.refresh();
        service.setRootPath(ws.dir);
        await service.refresh();
        expect(view.expanded).toEqual([]);
        service.dispose();
        ws.dispose();
    });

    it("a missing root is marked from the top level alone, with no theme to paint it", async () => {
        const ws = createTempWorkspace({ prefix: "diode-explorer-svc-roots-gone-", files: { "a/a.txt": "" } });
        const service = createService();
        service.setWorkspaceRoots([
            { name: "A", path: ws.path("a") },
            { name: "Gone", path: ws.path("gone") },
        ]);
        const provider = service.provider!;
        const [a, gone] = await provider.getChildren();
        expect(provider.getTreeItem(gone)).toMatchObject({ badge: "! ", labelColor: undefined });
        expect(provider.getTreeItem(a).badge).toBeUndefined();
        service.dispose();
        ws.dispose();
    });

    it("reveal: the deepest root whatever the order, the first of equal ones, a collapsed root expanded", async () => {
        const ws = createTempWorkspace({
            prefix: "diode-explorer-svc-roots-reveal-",
            files: { "outer/inner/f.txt": "" },
        });
        const target = ws.path("outer/inner/f.txt");
        const service = createService();
        const view = fakeView();
        service.attachView(view);
        const headOfReveal = async (roots: string[]): Promise<FileTreeNode> => {
            service.setWorkspaceRoots(roots.map((root) => ({ name: root, path: ws.path(root) })));
            view.revealed = [];
            view.expanded = [];
            expect(await service.revealPath(target)).toBe(true);
            return view.revealed[0][0];
        };

        expect(await headOfReveal(["outer/inner", "outer"])).toMatchObject({ name: "outer/inner", root: 0 });
        expect(view.expanded).toEqual([ws.path("outer/inner")]);
        expect(await headOfReveal(["outer", "outer/inner"])).toMatchObject({ name: "outer/inner", root: 1 });
        expect(await headOfReveal(["outer", "outer"])).toMatchObject({ name: "outer", root: 0 });
        service.dispose();
        ws.dispose();
    });

    it("isDirectory: a folder listed under any root", async () => {
        const ws = createTempWorkspace({
            prefix: "diode-explorer-svc-roots-isdir-",
            files: { "a/a.txt": "", "b/dir/x.txt": "" },
        });
        const service = createService();
        service.setWorkspaceRoots([
            { name: "A", path: ws.path("a") },
            { name: "B", path: ws.path("b") },
        ]);
        const provider = service.provider!;
        const [rootA, rootB] = await provider.getChildren();
        await provider.getChildren(rootA);
        await provider.getChildren(rootB);
        expect(service.isDirectory(ws.path("b/dir"))).toBe(true);
        service.dispose();
        ws.dispose();
    });
});
