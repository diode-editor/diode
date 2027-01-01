import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../TestUtils/AppTestHarness.ts";
import { fakeSource, item } from "../../../../TestUtils/extensionTreeViewFixture.ts";
import { TEST_LABELS } from "../../../../TestUtils/rowHover.ts";
import { simulateMouse } from "../../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../../TestUtils/testConfigurationService.ts";
import { flushMicrotasks } from "../../../../TestUtils/timing.ts";
import { MenuRegistryDIToken } from "../../../platform/actions/common/menuRegistry.ts";
import { MenuServiceDIToken } from "../../../platform/actions/common/menuService.ts";
import { ContextKeyServiceDIToken } from "../../../platform/contextkey/common/contextKeyService.ts";
import { ViewsServiceDIToken } from "../../browser/parts/views/viewsService.ts";
import { ManagedHoverServiceDIToken } from "../../services/hover/browser/managedHoverService.ts";

import { ExtensionTreeViewsAdapter } from "./extensionTreeViewsAdapter.ts";
import { ExtensionViewWelcomesDIToken } from "./extensionViewWelcomes.ts";

const VIEW = "ext.targets";

/** The whole workbench: hiding the side bar is its layout's business, a tree mounted alone does not see it. */
describe("ExtensionTreeViewsAdapter — a row's tooltip when the side bar is hidden", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(async () => {
        ws = createTempWorkspace({ prefix: "diode-tree-hover-", files: { "a.txt": "alpha\n" } });
        const configuration = createTestConfigurationService();
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            openFile: ws.path("a.txt"),
            focusEditor: true,
            size: new Size(80, 30),
            configurationService: configuration,
        });
        const { container } = h;
        const views = container.get(ViewsServiceDIToken);
        views.registerView({
            id: VIEW,
            containerId: "explorer",
            title: "TARGETS",
            order: 100,
            body: null,
            focus: () => undefined,
        });
        new ExtensionTreeViewsAdapter({
            views,
            welcomes: container.get(ExtensionViewWelcomesDIToken),
            commands: h.commands,
            menus: container.get(MenuRegistryDIToken),
            menuService: container.get(MenuServiceDIToken),
            contextMenu: { show: () => undefined } as never,
            contextKeys: container.get(ContextKeyServiceDIToken),
            configuration,
            workspace: { getWorkspaceFolders: () => [] } as never,
            labels: TEST_LABELS,
            colors: { resolve: () => undefined },
            hover: container.get(ManagedHoverServiceDIToken),
            notifyError: () => undefined,
        }).register(
            { viewId: VIEW, showCollapseAll: false, canSelectMany: false, manageCheckboxStateManually: false },
            fakeSource({ "": [item("a", "target-row", { tooltip: "Plain tip" })] }),
        );
        await vi.waitFor(async () => {
            await flushMicrotasks(10);
            expect(screen()).toContain("target-row");
        });
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    });

    afterEach(() => {
        vi.useRealTimers();
        h.dispose();
        ws.dispose();
    });

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    function hoverRow(): void {
        const lines = screen().split("\n");
        const y = lines.findIndex((line) => line.includes("target-row"));
        simulateMouse(h.testApp, "move", lines[y].indexOf("target-row"), y);
    }

    it("[api:TreeItem.tooltip] Ctrl+B closes the open popup together with the tree", () => {
        hoverRow();
        vi.advanceTimersByTime(500);
        expect(screen()).toContain("Plain tip");

        h.testApp.sendKey("Ctrl+B");
        vi.advanceTimersByTime(1000);

        expect(screen()).not.toContain("target-row");
        expect(screen()).not.toContain("Plain tip");
    });

    it("[api:TreeItem.tooltip] Ctrl+B before workbench.hover.delay is over leaves nothing to open", () => {
        hoverRow();
        vi.advanceTimersByTime(200);

        h.testApp.sendKey("Ctrl+B");
        vi.advanceTimersByTime(1000);

        expect(screen()).not.toContain("target-row");
        expect(screen()).not.toContain("Plain tip");
    });
});
