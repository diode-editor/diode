import * as path from "node:path";

import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { diskFileService } from "../../../../../TestUtils/diskFileService.ts";
import { createManagedHover } from "../../../../../TestUtils/managedHover.ts";
import { simulateClick, simulateMouse } from "../../../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { InMemoryFileClipboard } from "../../../../platform/clipboard/common/inMemoryFileClipboard.ts";
import type { InMemoryConfigurationService } from "../../../../platform/configuration/common/inMemoryConfigurationService.ts";
import { NULL_TREE_FILE_WATCHER } from "../../../../platform/files/common/iTreeFileWatcher.ts";
import { NERD_FONT_ICONS } from "../../../../platform/theme/common/productIconService.ts";
import { type IViewsHarness, makeViewsHarness, testView } from "../../../browser/parts/views/viewsService.testUtils.ts";
import type { IDecorationData } from "../../../services/decorations/common/decorations.ts";
import {
    DECORATION_CHANGE_DEBOUNCE_MS,
    DecorationsService,
} from "../../../services/decorations/common/decorationsService.ts";
import type { ManagedHoverService } from "../../../services/hover/browser/managedHoverService.ts";
import { LabelService } from "../../../services/label/common/labelService.ts";

import { EXPLORER_VIEW_ID, EXPLORER_VIEWLET_ID, ExplorerComponent } from "./explorerComponent.ts";
import { ExplorerService, ExplorerServiceDIToken } from "./explorerService.ts";

/** The Explorer's container over a real disk; the workspace is the home, so a path starts with `~/`. */
describe("ExplorerComponent — the tooltip of the row under the mouse", () => {
    let ws: ITempWorkspace;
    let views: IViewsHarness;
    let config: InMemoryConfigurationService;
    let decorations: DecorationsService;
    let answers: Record<string, IDecorationData | undefined>;
    let changes: Emitter<readonly Uri[] | undefined>;
    let service: ExplorerService;
    let component: ExplorerComponent;
    let hover: ManagedHoverService | undefined;
    let app: TestApp;

    async function setup(files: readonly string[], decorated: Record<string, IDecorationData> = {}): Promise<void> {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        ws = createTempWorkspace({
            prefix: "diode-explorer-tip-",
            files: Object.fromEntries(files.map((file) => [file, ""])),
        });
        views = makeViewsHarness();
        config = createTestConfigurationService();
        decorations = new DecorationsService();
        answers = { ...decorated };
        changes = new Emitter();
        decorations.registerDecorationsProvider({
            label: "demo",
            onDidChange: changes.event,
            provideDecorations: (uri) => Promise.resolve(answers[path.relative(ws.dir, uri.fsPath)]),
        });
        hover = undefined;
        const clipboard = new InMemoryFileClipboard();
        service = new ExplorerService(
            clipboard,
            config,
            diskFileService(),
            NULL_TREE_FILE_WATCHER,
            NERD_FONT_ICONS,
            decorations,
        );
        component = new ExplorerComponent(
            service,
            views.commands,
            clipboard,
            views.contextMenu,
            views.service,
            config,
            views.workspace,
            // The service needs the app's root: the callbacks run on mouse events, after both exist.
            {
                enter: (target) => {
                    hover?.enter(target);
                },
                leave: (target) => {
                    hover?.leave(target);
                },
                hide: (target) => {
                    hover?.hide(target);
                },
                update: (target) => {
                    hover?.update(target);
                },
            },
            new LabelService({ userHome: ws.dir }, "linux"),
            decorations,
        );
        views.service.registerView(testView("test.other", EXPLORER_VIEWLET_ID, 20));
        views.service.registerContainer({ id: "other", title: "OTHER", location: "sidebar", order: 1 });
        views.service.registerView(testView("test.elsewhere", "other", 0));
        service.setRootPath(ws.dir);
        views.service.attachRegisteredContainers();
        app = TestApp.createWithContent(views.root(EXPLORER_VIEWLET_ID), new Size(60, 16));
        hover = createManagedHover(app.root, app.backend);
        await service.refresh();
        // The providers answer, the explorer redraws.
        for (const file of Object.keys(decorated)) decorations.getDecoration(Uri.file(ws.path(file)), false);
        await settle();
    }

    afterEach(() => {
        vi.useRealTimers();
        component.dispose();
        service.dispose();
        decorations.dispose();
        ws.dispose();
    });

    /** The provider answers, then the service tells about it. */
    async function settle(): Promise<void> {
        await vi.advanceTimersByTimeAsync(2 * DECORATION_CHANGE_DEBOUNCE_MS);
    }

    function screen(): string {
        app.render();
        return app.backend.screenToString();
    }

    function rowY(label: string): number {
        const y = screen()
            .split("\n")
            .findIndex((line) => line.includes(label));
        expect(y, `row "${label}" in:\n${screen()}`).toBeGreaterThanOrEqual(0);
        return y;
    }

    function moveTo(label: string): void {
        simulateMouse(app, "move", 20, rowY(label));
    }

    function rest(label: string): void {
        moveTo(label);
        vi.advanceTimersByTime(500);
    }

    /** What the popup's only line says, `null` when it is closed. */
    function popup(): string | null {
        const lines = screen().split("\n");
        if (hover?.isOpen() !== true) return null;
        const { x, y } = hover.view.globalPosition;
        return lines[y + 1].slice(x).split("│")[1].trim();
    }

    const MODIFIED: IDecorationData = { letter: "M", tooltip: "Modified by demo", bubble: true };

    it("[api:FileDecoration.tooltip] [api:window.registerFileDecorationProvider] a file: its path, then the tooltip", async () => {
        await setup(["a.ts", "b.ts"], { "a.ts": MODIFIED });

        moveTo("a.ts");
        vi.advanceTimersByTime(499);
        expect(popup()).toBeNull();
        vi.advanceTimersByTime(1);
        expect(popup()).toBe("~/a.ts • Modified by demo");

        moveTo("b.ts");
        expect(popup()).toBe("~/b.ts");
    });

    it("[api:FileDecoration.tooltip] a folder above a propagating decoration contains emphasized items", async () => {
        await setup(["src/a.ts", "src/b.ts", "README.md"], { "src/a.ts": MODIFIED });

        rest("src");

        expect(popup()).toBe("~/src • Contains emphasized items");
    });

    it("explorer.decorations.colors and badges off leave the tooltip", async () => {
        await setup(["a.ts"], { "a.ts": MODIFIED });
        await config.updateValue("explorer.decorations.colors", false);
        await config.updateValue("explorer.decorations.badges", false);

        rest("a.ts");

        expect(popup()).toBe("~/a.ts • Modified by demo");
    });

    it("a compact row is its last folder", async () => {
        await setup(["pkg/a/b/one.ts", "pkg/a/b/two.ts"]);
        await service.revealPath(ws.path("pkg/a/b/one.ts"));

        rest("pkg/a/b");

        expect(popup()).toBe("~/pkg/a/b");
    });

    it("[api:FileDecoration.tooltip] a decoration changed under an open popup changes its text", async () => {
        await setup(["a.ts"], { "a.ts": MODIFIED });
        rest("a.ts");

        answers["a.ts"] = { letter: "U", tooltip: "Untracked" };
        changes.fire([Uri.file(ws.path("a.ts"))]);
        await settle();
        expect(popup()).toBe("~/a.ts • Untracked");

        answers["a.ts"] = undefined;
        changes.fire([Uri.file(ws.path("a.ts"))]);
        await settle();
        expect(popup()).toBe("~/a.ts");
    });

    it("a decoration change with no row hovered yet opens nothing", async () => {
        await setup(["a.ts"]);

        answers["a.ts"] = MODIFIED;
        changes.fire([Uri.file(ws.path("a.ts"))]);
        await settle();

        expect(popup()).toBeNull();
    });

    it("the mouse off the rows and a press on the row close it", async () => {
        await setup(["a.ts", "b.ts"]);
        rest("a.ts");
        simulateMouse(app, "move", 20, rowY("b.ts") + 1);
        expect(popup()).toBeNull();

        vi.advanceTimersByTime(1000);
        rest("a.ts");
        expect(popup()).toBe("~/a.ts");
        simulateClick(app, 20, rowY("a.ts"));
        expect(popup()).toBeNull();
    });

    it.each([
        [
            "collapsing the section",
            () => {
                views.paneView(EXPLORER_VIEWLET_ID).toggleCollapsed(EXPLORER_VIEW_ID);
            },
        ],
        [
            "another container in the side bar",
            () => {
                views.showViewlet("other");
            },
        ],
        [
            "another folder opened",
            () => {
                service.setRootPath(path.dirname(ws.dir));
            },
        ],
        [
            "the last folder closed",
            () => {
                service.setWorkspaceRoots([]);
            },
        ],
    ])("%s closes it", async (_name, act) => {
        await setup(["a.ts", "b.ts"]);
        rest("a.ts");
        expect(popup()).toBe("~/a.ts");

        act();

        expect(popup()).toBeNull();
    });
});

it("the whole workbench: a file row of the Explorer shows its path", async () => {
    const ws = createTempWorkspace({ prefix: "diode-tip-", files: { "a.txt": "alpha\n" } });
    const h = createAppTestHarness({
        workspaceFolder: ws.dir,
        size: new Size(120, 30),
        configurationService: createTestConfigurationService(),
    });
    const screen = (): string[] => {
        h.testApp.render();
        return h.testApp.backend.screenToString().split("\n");
    };
    try {
        await h.container.get(ExplorerServiceDIToken).refresh();
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        const y = screen().findIndex((line) => line.includes("a.txt"));

        simulateMouse(h.testApp, "move", screen()[y].indexOf("a.txt"), y);
        vi.advanceTimersByTime(500);

        expect(screen()[y + 2]).toContain(`│ ${ws.path("a.txt")} │`);
    } finally {
        vi.useRealTimers();
        h.dispose();
        ws.dispose();
    }
});
