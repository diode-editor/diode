import * as fs from "node:fs";

import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, describe, expect, it, vi } from "vitest";

import { diskFileService } from "../../../../../TestUtils/diskFileService.ts";
import { unseenRowHover } from "../../../../../TestUtils/rowHover.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { MenuRegistry } from "../../../../platform/actions/common/menuRegistry.ts";
import { MenuService } from "../../../../platform/actions/common/menuService.ts";
import { InMemoryFileClipboard } from "../../../../platform/clipboard/common/inMemoryFileClipboard.ts";
import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { ContextMenuService } from "../../../../platform/contextview/browser/contextMenuService.ts";
import type { ITreeFileChange, ITreeFileWatcher } from "../../../../platform/files/common/iTreeFileWatcher.ts";
import { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { NERD_FONT_ICONS } from "../../../../platform/theme/common/productIconService.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { WorkspaceContextService } from "../../../../platform/workspace/common/workspaceContextService.ts";
import { makeViewsHarness } from "../../../browser/parts/views/viewsService.testUtils.ts";
import { NULL_DECORATIONS_SERVICE } from "../../../services/decorations/common/decorations.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";
import { ThemeService } from "../../../services/themes/common/themeService.ts";
import { MENU_CONTRIBUTIONS } from "../../../workbench.common.main.ts";

import { ExplorerComponent } from "./explorerComponent.ts";
import { ExplorerService } from "./explorerService.ts";
import type { IExplorerRoot } from "./explorerTreeDataProvider.ts";

/** Upstream `explorerView.setTreeInput` with several roots; the roots go to the service directly. A real tree over a real disk. */
describe("ExplorerComponent — workspace folders as root rows", () => {
    let ws: ITempWorkspace;
    let service: ExplorerService;
    let component: ExplorerComponent;
    let app: TestApp;
    let listeners: Map<string, (changes: readonly ITreeFileChange[]) => void>;
    const theme = new ThemeService(WorkbenchTheme.fromThemeFile(darkPlusTheme));

    async function open(
        files: Record<string, string>,
        roots: readonly IExplorerRoot[] | ((ws: ITempWorkspace) => readonly IExplorerRoot[]),
        settings: Record<string, unknown> = {},
    ): Promise<void> {
        ws = createTempWorkspace({ prefix: "diode-explorer-roots-", files });
        listeners = new Map();
        const watcher: ITreeFileWatcher = {
            watchTree: (dirPath, _options, onChanges) => {
                listeners.set(dirPath, onChanges);
                return {
                    dispose: () => {
                        listeners.delete(dirPath);
                    },
                };
            },
        };
        const clipboard = new InMemoryFileClipboard();
        const config = createTestConfigurationService(settings);
        service = new ExplorerService(
            clipboard,
            config,
            diskFileService(),
            watcher,
            NERD_FONT_ICONS,
            NULL_DECORATIONS_SERVICE,
            theme,
        );
        const commands = new CommandRegistry();
        component = new ExplorerComponent(
            service,
            commands,
            clipboard,
            new ContextMenuService(
                new MenuService(
                    new MenuRegistry(commands, new KeybindingRegistry(), new ContextKeyService(), MENU_CONTRIBUTIONS),
                ),
            ),
            makeViewsHarness().service,
            config,
            new WorkspaceContextService(),
            ...unseenRowHover(),
        );
        service.setWorkspaceRoots(typeof roots === "function" ? roots(ws) : roots);
        app = TestApp.createWithContent(component.view, new Size(40, 20));
        service.focus();
        await service.refresh();
    }

    /** Each row with its indent kept: the depth is what tells a root from its entries. */
    function rows(): string[] {
        app.render();
        return app.backend
            .screenToString()
            .split("\n")
            .map((row) => row.trimEnd())
            .filter((row) => row.trim() !== "");
    }

    function labels(): string[] {
        return rows().map((row) => row.trim());
    }

    function indentOf(label: string): number {
        const row = rows().find((r) => r.trim().endsWith(label));
        if (row === undefined) throw new Error(`no row "${label}" in:\n${rows().join("\n")}`);
        return row.indexOf(label);
    }

    afterEach(() => {
        component.dispose();
        service.dispose();
        ws.dispose();
    });

    it("roots are rows in the workspace's order (not by name), labelled with the folder's name, expanded", async () => {
        await open({ "z/z.txt": "", "a/a.txt": "" }, (w) => [
            { name: "Zeta", path: w.path("z") },
            { name: "Alpha", path: w.path("a") },
        ]);
        expect(labels()).toEqual([
            expect.stringMatching(/Zeta$/),
            expect.stringMatching(/z\.txt$/),
            expect.stringMatching(/Alpha$/),
            expect.stringMatching(/a\.txt$/),
        ]);
        expect(indentOf("z.txt")).toBeGreaterThan(indentOf("Zeta"));
        expect(indentOf("Alpha")).toBe(indentOf("Zeta"));
    });

    it("one folder still gets its row, like upstream for any workspace file", async () => {
        await open({ "only/x.txt": "" }, (w) => [{ name: "only", path: w.path("only") }]);
        expect(labels()).toEqual([expect.stringMatching(/only$/), expect.stringMatching(/x\.txt$/)]);
    });

    it("without a saved state only the first five roots are expanded", async () => {
        const names = ["r1", "r2", "r3", "r4", "r5", "r6"];
        await open(Object.fromEntries(names.map((n) => [`${n}/${n}.txt`, ""])), (w) =>
            names.map((name) => ({ name, path: w.path(name) })),
        );
        const shown = labels().join("\n");
        for (const name of names.slice(0, 5)) expect(shown).toContain(`${name}.txt`);
        expect(shown).toContain("r6");
        expect(shown).not.toContain("r6.txt");
    });

    it("a root collapses and expands again", async () => {
        await open({ "a/a.txt": "" }, (w) => [{ name: "A", path: w.path("a") }]);
        app.sendKey("ArrowLeft");
        await vi.waitFor(() => {
            expect(labels()).toEqual([expect.stringMatching(/A$/)]);
        });
        app.sendKey("ArrowRight");
        await vi.waitFor(() => {
            expect(labels()[1]).toMatch(/a\.txt$/);
        });
    });

    it("a root with a single subfolder doesn't merge with it; compact folders works inside", async () => {
        await open({ "r/pkg/a/b/C.java": "" }, (w) => [{ name: "r", path: w.path("r") }]);
        expect(labels()[0]).toMatch(/(^|\s)r$/);
        expect(labels()[1]).toMatch(/pkg$/);
        app.sendKey("ArrowDown");
        app.sendKey("ArrowRight");
        await vi.waitFor(() => {
            expect(labels()[1]).toMatch(/pkg\/a\/b$/);
        });
        expect(labels()[2]).toMatch(/C\.java$/);
    });

    it("nested roots: both show the file; selection and expansion are their own", async () => {
        await open({ "outer/inner/f.txt": "", "outer/top.txt": "" }, (w) => [
            { name: "Outer", path: w.path("outer") },
            { name: "Inner", path: w.path("outer/inner") },
        ]);
        expect(labels()).toEqual([
            expect.stringMatching(/Outer$/),
            expect.stringMatching(/inner$/),
            expect.stringMatching(/top\.txt$/),
            expect.stringMatching(/Inner$/),
            expect.stringMatching(/f\.txt$/),
        ]);
        // Expanding "inner" under Outer leaves Inner as it was: the file shows under both.
        app.sendKey("ArrowDown");
        app.sendKey("ArrowRight");
        await vi.waitFor(() => {
            expect(labels().filter((l) => l.endsWith("f.txt"))).toHaveLength(2);
        });
        // Collapsing the Inner root leaves Outer's "inner" expanded. Rows: Outer, inner, f.txt, top.txt, Inner.
        for (let i = 0; i < 3; i++) app.sendKey("ArrowDown");
        app.sendKey("ArrowLeft");
        await vi.waitFor(() => {
            expect(labels().filter((l) => l.endsWith("f.txt"))).toHaveLength(1);
        });
        expect(labels()[2]).toMatch(/f\.txt$/);
        expect(service.getSelectedPaths()).toEqual([ws.path("outer/inner")]);
    });

    it("reveal goes to the deepest root of nested ones", async () => {
        await open({ "outer/inner/deep/f.txt": "" }, (w) => [
            { name: "Outer", path: w.path("outer") },
            { name: "Inner", path: w.path("outer/inner") },
        ]);
        expect(await service.revealPath(ws.path("outer/inner/deep/f.txt"))).toBe(true);
        const all = labels();
        const selected = all.findIndex((l) => l.endsWith("f.txt"));
        // Under Inner (the last root), not under Outer's "inner" row, which stays collapsed.
        expect(all.slice(0, selected).some((l) => l.endsWith("Inner"))).toBe(true);
        expect(all.filter((l) => l.endsWith("f.txt"))).toHaveLength(1);
        expect(service.getSelectedPaths()).toEqual([ws.path("outer/inner/deep/f.txt")]);
        expect(await service.revealPath(ws.path("elsewhere.txt"))).toBe(false);
    });

    it("files.exclude counts from each root", async () => {
        await open(
            { "a/gen/x.txt": "", "a/keep.txt": "", "b/gen/y.txt": "", "b/b.txt": "" },
            (w) => [
                { name: "A", path: w.path("a") },
                { name: "B", path: w.path("b") },
            ],
            { "files.exclude": { gen: true } },
        );
        expect(labels()).toEqual([
            expect.stringMatching(/A$/),
            expect.stringMatching(/keep\.txt$/),
            expect.stringMatching(/B$/),
            expect.stringMatching(/b\.txt$/),
        ]);
    });

    it("each root is watched; a change in one rereads only that root", async () => {
        await open({ "a/a.txt": "", "b/b.txt": "" }, (w) => [
            { name: "A", path: w.path("a") },
            { name: "B", path: w.path("b") },
        ]);
        expect(listeners.has(ws.path("a"))).toBe(true);
        expect(listeners.has(ws.path("b"))).toBe(true);

        ws.writeFile("a/new-a.txt", "");
        ws.writeFile("b/new-b.txt", "");
        listeners.get(ws.path("a"))?.([{ type: "created", path: ws.path("a/new-a.txt") }]);

        await vi.waitFor(() => {
            expect(labels().join("\n")).toContain("new-a.txt");
        });
        expect(labels().join("\n")).not.toContain("new-b.txt");
    });

    it("a change in an expanded folder of the second root rereads that folder's row", async () => {
        await open({ "a/a.txt": "", "b/sub/old.txt": "" }, (w) => [
            { name: "A", path: w.path("a") },
            { name: "B", path: w.path("b") },
        ]);
        // Rows: A, a.txt, B, sub.
        for (let i = 0; i < 3; i++) app.sendKey("ArrowDown");
        app.sendKey("ArrowRight");
        await vi.waitFor(() => {
            expect(labels().join("\n")).toContain("old.txt");
        });

        ws.writeFile("b/sub/new.txt", "");
        listeners.get(ws.path("b/sub"))?.([{ type: "created", path: ws.path("b/sub/new.txt") }]);

        await vi.waitFor(() => {
            expect(labels()).toEqual([
                expect.stringMatching(/A$/),
                expect.stringMatching(/a\.txt$/),
                expect.stringMatching(/B$/),
                expect.stringMatching(/sub$/),
                expect.stringMatching(/new\.txt$/),
                expect.stringMatching(/old\.txt$/),
            ]);
        });
    });

    it("a missing root stays a row with upstream's '!' in list.invalidItemForeground; its neighbour works", async () => {
        // The broken root isn't first: the cursor row paints its label in the selection color.
        await open({ "a/a.txt": "" }, (w) => [
            { name: "A", path: w.path("a") },
            { name: "Gone", path: w.path("gone") },
        ]);
        const all = rows();
        expect(all.map((r) => r.trim())).toEqual([
            expect.stringMatching(/A$/),
            expect.stringMatching(/a\.txt$/),
            expect.stringMatching(/Gone\s+!$/),
        ]);
        const y = all.findIndex((r) => r.includes("Gone"));
        expect(app.backend.getFgAt(new Point(all[y].indexOf("Gone"), y))).toBe(
            theme.theme.getColor("list.invalidItemForeground"),
        );

        // Once the folder appears, a refresh drops the mark.
        fs.mkdirSync(ws.path("gone"));
        await service.refresh();
        expect(rows()[2].trim()).toMatch(/Gone$/);
    });

    it("a root deleted on disk while the window is open gets the '!' without a manual refresh", async () => {
        await open({ "a/a.txt": "", "b/b.txt": "" }, (w) => [
            { name: "A", path: w.path("a") },
            { name: "B", path: w.path("b") },
        ]);

        fs.rmSync(ws.path("b"), { recursive: true });
        listeners.get(ws.path("b"))?.([
            { type: "deleted", path: ws.path("b/b.txt") },
            { type: "deleted", path: ws.path("b") },
        ]);

        // Upstream: a DELETED event under a root refreshes the tree, and the root that fails to resolve is decorated.
        await vi.waitFor(() => {
            expect(labels()).toEqual([
                expect.stringMatching(/A$/),
                expect.stringMatching(/a\.txt$/),
                expect.stringMatching(/B\s+!$/),
            ]);
        });
    });

    it("New File without a selection targets the first root; on a root row, the root itself", async () => {
        await open({ "a/a.txt": "", "b/b.txt": "" }, (w) => [
            { name: "A", path: w.path("a") },
            { name: "B", path: w.path("b") },
        ]);
        expect(service.getPasteTargetDir()).toBe(ws.path("a"));
        app.sendKey("ArrowDown");
        app.sendKey("ArrowDown");
        expect(service.getPasteTargetDir()).toBe(ws.path("b"));
        expect(service.isRoot(ws.path("b"))).toBe(true);
        expect(service.isRoot(ws.path("b/b.txt"))).toBe(false);
    });

    it("a cut file is dimmed under every root that shows it", async () => {
        await open({ "outer/inner/f.txt": "" }, (w) => [
            { name: "Outer", path: w.path("outer") },
            { name: "Inner", path: w.path("outer/inner") },
        ]);
        const provider = service.provider;
        if (!provider) throw new Error("no provider");
        expect(provider.keysForPath(ws.path("outer/inner/f.txt"))).toEqual([
            `0:${ws.path("outer/inner/f.txt")}`,
            `1:${ws.path("outer/inner/f.txt")}`,
        ]);
    });
});
