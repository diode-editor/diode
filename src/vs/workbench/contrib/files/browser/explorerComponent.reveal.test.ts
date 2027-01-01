import * as os from "node:os";
import * as path from "node:path";

import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { diskFileService } from "../../../../../TestUtils/diskFileService.ts";
import { unseenRowHover } from "../../../../../TestUtils/rowHover.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { MenuRegistry } from "../../../../platform/actions/common/menuRegistry.ts";
import { MenuService } from "../../../../platform/actions/common/menuService.ts";
import { InMemoryFileClipboard } from "../../../../platform/clipboard/common/inMemoryFileClipboard.ts";
import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { NULL_CONFIGURATION_SERVICE } from "../../../../platform/configuration/common/nullConfigurationService.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { ContextMenuService } from "../../../../platform/contextview/browser/contextMenuService.ts";
import { NULL_TREE_FILE_WATCHER } from "../../../../platform/files/common/iTreeFileWatcher.ts";
import { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { WorkspaceContextService } from "../../../../platform/workspace/common/workspaceContextService.ts";
import { makeViewsHarness } from "../../../browser/parts/views/viewsService.testUtils.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";
import { ThemeService } from "../../../services/themes/common/themeService.ts";
import { MENU_CONTRIBUTIONS } from "../../../workbench.common.main.ts";

import { ExplorerComponent } from "./explorerComponent.ts";
import { ExplorerService } from "./explorerService.ts";

describe("ExplorerService — revealPath (via the ExplorerComponent tree)", () => {
    let ws: ITempWorkspace;
    let service: ExplorerService;
    let component: ExplorerComponent;
    let app: TestApp;

    beforeEach(async () => {
        ws = createTempWorkspace({
            prefix: "diode-explorer-reveal-",
            files: { "src/deep/target.ts": "", "README.md": "" },
        });

        const clipboard = new InMemoryFileClipboard();
        service = new ExplorerService(clipboard, NULL_CONFIGURATION_SERVICE, diskFileService(), NULL_TREE_FILE_WATCHER);
        const contextMenuService = new ContextMenuService(
            new MenuService(
                new MenuRegistry(
                    new CommandRegistry(),
                    new KeybindingRegistry(),
                    new ContextKeyService(),
                    MENU_CONTRIBUTIONS,
                ),
            ),
        );
        component = new ExplorerComponent(
            service,
            new CommandRegistry(),
            clipboard,
            contextMenuService,
            makeViewsHarness().service,
            NULL_CONFIGURATION_SERVICE,
            new WorkspaceContextService(),
            ...unseenRowHover(),
        );
        service.setRootPath(ws.dir);
        app = TestApp.createWithContent(component.view, new Size(40, 15));
        await service.refresh();
        app.render();
    });

    afterEach(() => {
        component.dispose();
        service.dispose();
        ws.dispose();
    });

    it("expands ancestor directories and selects a nested file", async () => {
        expect(app.backend.screenToString()).not.toContain("target.ts");

        const targetPath = path.join(ws.dir, "src", "deep", "target.ts");
        const revealed = await service.revealPath(targetPath);
        app.render();

        expect(revealed).toBe(true);
        const output = app.backend.screenToString();
        expect(output).toContain("deep");
        expect(output).toContain("target.ts");
        expect(service.getSelectedPaths()).toEqual([targetPath]);
    });

    it("reveals a top-level file without expanding subtrees", async () => {
        const targetPath = ws.path("README.md");
        const revealed = await service.revealPath(targetPath);
        app.render();

        expect(revealed).toBe(true);
        expect(service.getSelectedPaths()).toEqual([targetPath]);
        // No directory was expanded — the nested file stays hidden.
        expect(app.backend.screenToString()).not.toContain("target.ts");
    });

    it("returns false for a path outside the workspace root", async () => {
        const outside = path.join(os.tmpdir(), "diode-elsewhere", "x.ts");
        expect(await service.revealPath(outside)).toBe(false);
    });

    it("returns false when filePath equals the root", async () => {
        expect(await service.revealPath(ws.dir)).toBe(false);
    });

    it("returns false before a root is assigned (no view)", async () => {
        const bare = new ExplorerService(
            new InMemoryFileClipboard(),
            NULL_CONFIGURATION_SERVICE,
            diskFileService(),
            NULL_TREE_FILE_WATCHER,
        );
        expect(await bare.revealPath("/anything.ts")).toBe(false);
        bare.dispose();
    });
});
