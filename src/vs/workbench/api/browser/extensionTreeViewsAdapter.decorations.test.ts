import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createManagedHover } from "../../../../TestUtils/managedHover.ts";
import { TEST_LABELS } from "../../../../TestUtils/rowHover.ts";
import { simulateMouse } from "../../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../../TestUtils/TestApp.ts";
import { createTestConfigurationService } from "../../../../TestUtils/testConfigurationService.ts";
import { flushMicrotasks } from "../../../../TestUtils/timing.ts";
import { Emitter } from "../../../base/common/event.ts";
import { Uri } from "../../../base/common/uri.ts";
import { ContextKeyService } from "../../../platform/contextkey/common/contextKeyService.ts";
import { makeViewsHarness, testView } from "../../browser/parts/views/viewsService.testUtils.ts";
import type { IDecorationData } from "../../services/decorations/common/decorations.ts";
import { DecorationsService } from "../../services/decorations/common/decorationsService.ts";
import type { ManagedHoverService } from "../../services/hover/browser/managedHoverService.ts";
import type { IExtensionTreeDataSource } from "../common/iExtensionTreeViewsSink.ts";
import type { IWireTreeItem } from "../common/treeViewWireTypes.ts";

import { ExtensionTreeViewsAdapter } from "./extensionTreeViewsAdapter.ts";
import { ExtensionViewWelcomes } from "./extensionViewWelcomes.ts";

const VIEW = "ext.decorated";
const WAIT = { timeout: 2000, interval: 10 };

function item(handle: string, label: string, extra: Partial<IWireTreeItem> = {}): IWireTreeItem {
    return { handle, label, collapsibleState: 0, ...extra };
}

function source(rows: readonly IWireTreeItem[]): IExtensionTreeDataSource {
    return {
        getChildren: (parent) => Promise.resolve(parent === undefined ? rows : []),
        executeCommand: () => Promise.resolve(),
        setVisible: () => undefined,
        setExpanded: () => undefined,
        setSelection: () => undefined,
        setCheckboxState: () => undefined,
    };
}

describe("ExtensionTreeViewsAdapter — file decorations", () => {
    let decorations: DecorationsService;

    afterEach(() => {
        decorations.dispose();
    });

    async function setup(rows: readonly IWireTreeItem[], answer: (uri: Uri) => IDecorationData | undefined) {
        const h = makeViewsHarness();
        h.service.registerContainer({ id: "sb", title: "SB", location: "sidebar", order: 0, isDefault: true });
        h.service.registerView(testView(VIEW, "sb", 0, { body: null }));
        h.commands.register(`${VIEW}.focus`, () => undefined);
        h.service.attachRegisteredContainers();
        h.showViewlet("sb");
        decorations = new DecorationsService();
        const changes = new Emitter<readonly Uri[] | undefined>();
        decorations.registerDecorationsProvider({
            label: "test",
            onDidChange: changes.event,
            provideDecorations: (uri) => Promise.resolve(answer(uri)),
        });
        const getDecoration = vi.spyOn(decorations, "getDecoration");
        const configuration = createTestConfigurationService();
        // Made with the app, after the tree: the callbacks tell about the mouse later.
        let hover: ManagedHoverService | undefined;
        const adapter = new ExtensionTreeViewsAdapter({
            views: h.service,
            welcomes: new ExtensionViewWelcomes(h.service, new ContextKeyService(), { open: () => undefined }),
            commands: h.commands,
            menus: h.menuRegistry,
            menuService: h.menuService,
            contextMenu: h.contextMenu,
            contextKeys: h.contextKeys,
            configuration,
            workspace: h.workspace,
            labels: TEST_LABELS,
            colors: { resolve: (id) => (id === "known.color" ? 0x123456 : undefined) },
            decorations,
            hover: {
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
            notifyError: () => undefined,
        });
        adapter.register(
            { viewId: VIEW, showCollapseAll: false, canSelectMany: false, manageCheckboxStateManually: false },
            source(rows),
        );
        const app = TestApp.createWithContent(h.root("sb"), new Size(60, 10));
        hover = createManagedHover(app.root, app.backend, configuration);
        /** The popup's line for the row under the mouse; `null` — it is closed. */
        const popup = (): string | null => {
            app.render();
            const line = app.backend
                .screenToString()
                .split("\n")
                .find((row) => row.includes("│ "));
            return hover?.isOpen() ? (line?.split("│")[1].trim() ?? "") : null;
        };
        const moveTo = (label: string): void => {
            app.render();
            const rows = app.backend.screenToString().split("\n");
            simulateMouse(
                app,
                "move",
                30,
                rows.findIndex((row) => row.includes(label)),
            );
        };
        const badgeOf = (label: string): string => {
            app.render();
            const row = app.backend
                .screenToString()
                .split("\n")
                .find((line) => line.includes(` ${label} `) || line.trimEnd().endsWith(` ${label}`));
            if (row === undefined) throw new Error(`no row "${label}"`);
            return row.slice(row.indexOf(label) + label.length).trim();
        };
        await flushMicrotasks(10);
        return { adapter, app, badgeOf, popup, moveTo, changes, getDecoration, configuration };
    }

    it("a folder is a row that expands or has ThemeIcon.Folder, as upstream getFileKind; ThemeIcon.File is a file", async () => {
        const child = (name: string): string => `file:///${name}/child.txt`;
        const rows = [
            item("1", "expands", { resourceUri: "file:///expands", collapsibleState: 1 }),
            item("2", "folderIcon", { resourceUri: "file:///folderIcon", themeIcon: { id: "folder" } }),
            item("3", "fileIcon", { resourceUri: "file:///fileIcon", themeIcon: { id: "file" }, collapsibleState: 1 }),
            item("4", "codicon", { resourceUri: "file:///codicon", themeIcon: { id: "package" }, collapsibleState: 1 }),
            item("5", "leaf", { resourceUri: "file:///leaf" }),
        ];
        const f = await setup(rows, (uri) =>
            uri.path.endsWith("child.txt") ? { letter: "C", bubble: true } : undefined,
        );
        // The children are known to the service only once asked about, as rows elsewhere would ask.
        for (const name of ["expands", "folderIcon", "fileIcon", "codicon", "leaf"]) {
            decorations.getDecoration(Uri.parse(child(name)), false);
        }

        await vi.waitFor(() => {
            expect(f.badgeOf("expands")).toBe("●");
        }, WAIT);
        expect(f.badgeOf("folderIcon")).toBe("●");
        expect(f.badgeOf("codicon")).toBe("●");
        expect(f.badgeOf("fileIcon")).toBe("");
        expect(f.badgeOf("leaf")).toBe("");
    });

    it("[api:FileDecoration.tooltip] a row with a resource: its path or its own string tooltip, then the decoration's", async () => {
        const f = await setup(
            [
                item("1", "plain", { resourceUri: "maven:/home/me/plain?conflict" }),
                item("2", "named", { resourceUri: "maven:/home/me/named?conflict", tooltip: "own" }),
                item("3", "marked", { resourceUri: "maven:/home/me/marked?conflict", tooltip: { value: "**md**" } }),
                item("4", "folder", { resourceUri: "maven:/home/me/plain", collapsibleState: 1 }),
                item("5", "bare", { resourceUri: "maven:/home/me/bare" }),
            ],
            (uri) => (uri.query === "conflict" ? { letter: "C", tooltip: "omitted for conflict" } : undefined),
        );
        await f.configuration.updateValue("workbench.hover.delay", 0);
        await vi.waitFor(() => {
            expect(f.badgeOf("marked")).toBe("C");
        }, WAIT);

        f.moveTo("plain");
        expect(f.popup()).toBe("~/plain • omitted for conflict");
        f.moveTo("named");
        expect(f.popup()).toBe("own • omitted for conflict");
        f.moveTo("marked");
        expect(f.popup()).toBe("md");
        f.moveTo("bare");
        expect(f.popup()).toBe("~/bare");
    });

    it("[api:FileDecoration.tooltip] a decoration changed under an open popup changes its text", async () => {
        let tooltip = "Modified";
        const f = await setup([item("1", "a.txt", { resourceUri: "file:///home/me/a.txt" })], () => ({ tooltip }));
        await f.configuration.updateValue("workbench.hover.delay", 0);
        f.moveTo("a.txt");
        await vi.waitFor(() => {
            expect(f.popup()).toBe("~/a.txt • Modified");
        }, WAIT);

        tooltip = "Untracked";
        f.changes.fire([Uri.parse("file:///home/me/a.txt")]);

        await vi.waitFor(() => {
            expect(f.popup()).toBe("~/a.txt • Untracked");
        }, WAIT);
    });

    it("a color the theme lacks leaves the row uncolored and keeps its badge", async () => {
        const f = await setup([item("1", "a.txt", { resourceUri: "file:///a.txt" })], () => ({
            letter: "U",
            color: "missing.color",
        }));
        await vi.waitFor(() => {
            expect(f.badgeOf("a.txt")).toBe("U");
        }, WAIT);
    });

    it("a change of a resource no row shows, or of another explorer setting, does not redraw the tree", async () => {
        const f = await setup([item("1", "a.txt", { resourceUri: "file:///a.txt" })], () => ({ letter: "A" }));
        await vi.waitFor(() => {
            expect(f.badgeOf("a.txt")).toBe("A");
        }, WAIT);
        const before = f.getDecoration.mock.calls.length;

        f.changes.fire([Uri.parse("file:///elsewhere.txt")]);
        await new Promise((resolve) => setTimeout(resolve, 150));
        await f.configuration.updateValue("explorer.compactFolders", false);
        await flushMicrotasks(10);
        f.app.render();
        expect(f.getDecoration.mock.calls.length).toBe(before);

        await f.configuration.updateValue("explorer.decorations.badges", false);
        await vi.waitFor(() => {
            expect(f.badgeOf("a.txt")).toBe("");
        }, WAIT);
    });
});
