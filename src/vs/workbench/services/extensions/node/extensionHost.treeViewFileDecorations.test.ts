import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { CODICON_GLYPHS } from "../../../../base/common/codicons.generated.ts";
import { codicon } from "../../../../base/common/codicons.ts";
import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";
import { computeThemeVars } from "../../../../platform/theme/browser/themeStyleVars.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { ExtensionTreeViewsAdapter } from "../../../api/browser/extensionTreeViewsAdapter.ts";
import { ExtensionViewWelcomes } from "../../../api/browser/extensionViewWelcomes.ts";
import { ThemeColorResolverAdapter } from "../../../api/browser/themeColorResolverAdapter.ts";
import { makeViewsHarness, testView } from "../../../browser/parts/views/viewsService.testUtils.ts";
import { DecorationsService } from "../../decorations/common/decorationsService.ts";
import { darkPlusTheme } from "../../themes/common/themes/darkPlus.ts";
import { lightPlusTheme } from "../../themes/common/themes/lightPlus.ts";
import { ThemeService } from "../../themes/common/themeService.ts";

const VIEW = "test.decorated";
const THEME = WorkbenchTheme.fromThemeFile(darkPlusTheme);
const RED = THEME.getColor("charts.red");
const EDIT = CODICON_GLYPHS.edit ?? "";
const WAIT = { timeout: 5000, interval: 20 };

/**
 * A real subprocess's tree and file decoration provider, the host's real decorations service between them, checked
 * in the frame: what Maven for Java's Dependencies show with a conflict.
 */
describe("ExtensionHost — file decorations on extension tree rows", () => {
    let harness: IExtensionHarness | undefined;
    let decorations: DecorationsService | undefined;

    afterEach(async () => {
        await harness?.dispose();
        harness = undefined;
        decorations?.dispose();
    });

    async function setup(width = 40) {
        const h = makeViewsHarness();
        h.service.registerContainer({ id: "sb", title: "SB", location: "sidebar", order: 0, isDefault: true });
        h.service.registerView(testView(VIEW, "sb", 0, { body: null }));
        h.commands.register(`${VIEW}.focus`, () => undefined);
        h.commands.register("test.inline", () => undefined, "Edit");
        h.menuRegistry.appendMenuItem({
            menuId: MenuId.ViewItemContext,
            command: "test.inline",
            when: `view == ${VIEW} && viewItem == file`,
            group: "inline",
            icon: codicon("edit"),
        });
        h.service.attachRegisteredContainers();
        h.showViewlet("sb");
        const configuration = createTestConfigurationService();
        decorations = new DecorationsService();
        const adapter = new ExtensionTreeViewsAdapter({
            views: h.service,
            welcomes: new ExtensionViewWelcomes(h.service, h.contextKeys, h.commands, {
                open: () => Promise.resolve(false),
            }),
            commands: h.commands,
            menus: h.menuRegistry,
            menuService: h.menuService,
            contextMenu: h.contextMenu,
            contextKeys: h.contextKeys,
            configuration,
            workspace: h.workspace,
            colors: new ThemeColorResolverAdapter(new ThemeService(THEME)),
            decorations,
            notifyError: () => undefined,
            logger: { warn: () => undefined, error: () => undefined } as unknown as ILogger,
        });
        harness = await createExtensionTestHarness({
            extensions: [extensionFixture(VIEW, "treeViewFileDecorationsExtension.cjs")],
            treeViewsSink: adapter,
            fileDecorations: decorations,
        });
        const ext = harness;
        const app = TestApp.createWithContent(h.root("sb"), new Size(width, 8));
        const rows = (): string[] => {
            app.render();
            return app.backend
                .screenToString()
                .split("\n")
                .map((row) => row.trimEnd());
        };
        const rowOf = (label: string): { y: number; row: string } => {
            const all = rows();
            const y = all.findIndex((row) => new RegExp(`(^|\\s)${label.replace(".", "\\.")}(\\s|$)`).test(row));
            expect(y, `row "${label}" in frame:\n${all.join("\n")}`).toBeGreaterThanOrEqual(0);
            return { y, row: all[y] };
        };
        /** What follows the label to the right edge (the description, the inline glyphs, the badge), spaces collapsed. */
        const after = (label: string): string => {
            const { row } = rowOf(label);
            return row
                .slice(row.indexOf(label) + label.length)
                .trim()
                .replaceAll(/\s+/g, " ");
        };
        const labelFg = (label: string): number | undefined => {
            const { y, row } = rowOf(label);
            return app.backend.getFgAt(new Point(row.indexOf(label), y));
        };
        /** The color of the row's last character: its badge. */
        const badgeFg = (label: string): number | undefined => {
            const { y, row } = rowOf(label);
            return app.backend.getFgAt(new Point(row.length - 1, y));
        };
        const run = async (command: string, ...args: unknown[]): Promise<unknown> =>
            await ext.commandRegistry.execute(command, ...args);
        const asked = async (): Promise<string[]> => (await run(`${VIEW}.asked`)) as string[];
        // The first answer: the badge of `a.txt`, whatever is left of its label.
        await vi.waitFor(() => {
            expect(rows().some((row) => row.endsWith("F"))).toBe(true);
        }, WAIT);
        const tree = adapter.getTree(VIEW);
        if (tree === undefined) throw new Error("no tree");
        return { app, rows, after, labelFg, badgeFg, run, asked, configuration, tree };
    }

    it("(a, b, f) only the row whose uri has the query is decorated; its folder shows '●' and its color", async () => {
        const { after, labelFg, badgeFg, asked } = await setup();

        expect(after("a.txt")).toBe("desc F");
        expect(labelFg("a.txt")).toBe(RED);
        // Upstream `getFileKind`: a row that expands is a folder and gets the bubbling data of its descendants.
        expect(after("dir")).toBe("●");
        // The cursor row keeps the label in the cursor's color; the badge takes the decoration's.
        expect(badgeFg("dir")).toBe(RED);
        expect(after("b.txt")).toBe("");
        expect(labelFg("b.txt")).not.toBe(RED);
        // Asked by `resourceUri` with its query; the row without one is not asked about, though its id is a uri.
        expect(after("plain")).toBe("");
        const uris = await asked();
        expect(uris).toEqual(expect.arrayContaining(["file:///x", "file:///x/a.txt?flag", "file:///x/b.txt"]));
        expect(uris).toHaveLength(3);
    });

    it("(c) explorer.decorations.badges and colors turn the badge and the color off live, and back", async () => {
        const { after, labelFg, configuration, asked } = await setup();
        const before = (await asked()).length;

        await configuration.updateValue("explorer.decorations.badges", false);
        await vi.waitFor(() => {
            expect(after("a.txt")).toBe("desc");
        }, WAIT);
        expect(after("dir")).toBe("");
        expect(labelFg("a.txt")).toBe(RED);

        await configuration.updateValue("explorer.decorations.colors", false);
        await vi.waitFor(() => {
            expect(labelFg("a.txt")).not.toBe(RED);
        }, WAIT);

        await configuration.updateValue("explorer.decorations.badges", true);
        await configuration.updateValue("explorer.decorations.colors", true);
        await vi.waitFor(() => {
            expect(after("a.txt")).toBe("desc F");
            expect(labelFg("a.txt")).toBe(RED);
        }, WAIT);
        // The redraw draws from the service's cache.
        expect(await asked()).toHaveLength(before);
    });

    it("(d) fire(undefined) with a new answer redraws the row; the cursor stays", async () => {
        const { app, after, run, tree } = await setup();
        tree.focus();
        app.sendKey("ArrowDown");
        const cursor = tree.treeElement.getSelectedNode()?.handle;

        await run(`${VIEW}.letter`, "G");
        await vi.waitFor(() => {
            expect(after("a.txt")).toMatch(/G$/);
        }, WAIT);
        expect(tree.treeElement.getSelectedNode()?.handle).toBe(cursor);
    });

    it("(e) a refresh with another query decorates the new uri, the old badge does not stick", async () => {
        const { after, run } = await setup();

        await run(`${VIEW}.query`, "other");
        await vi.waitFor(() => {
            expect(after("a.txt")).toBe("desc O");
        }, WAIT);

        await run(`${VIEW}.query`, "");
        await vi.waitFor(() => {
            expect(after("a.txt")).toBe("desc");
        }, WAIT);
    });

    it("(g) the description and the inline button stay beside the badge on the cursor row", async () => {
        const { app, after, tree } = await setup();
        tree.focus();
        app.sendKey("ArrowDown");

        const rest = after("a.txt");
        expect(rest.startsWith("desc")).toBe(true);
        expect(rest.endsWith("F")).toBe(true);
        expect(rest).toContain(EDIT);
        expect(rest.indexOf(EDIT)).toBeGreaterThan(rest.indexOf("desc"));
    });

    it("a narrow sidebar cuts the label's end, the badge stays at the edge", async () => {
        const { rows } = await setup(11);
        const row = rows().find((line) => line.includes(" a.")) ?? "";
        expect(row.trimEnd()).toMatch(/ a\.F$/);
    });

    it("a theme change repaints the color without asking the provider again", async () => {
        const { app, labelFg, asked } = await setup();
        const before = (await asked()).length;
        const light = WorkbenchTheme.fromThemeFile(lightPlusTheme);
        expect(light.getColor("charts.red")).not.toBe(RED);
        app.root.setStyleVars(computeThemeVars(light));
        await settle(150);

        expect(labelFg("a.txt")).toBe(light.getColor("charts.red"));
        expect(await asked()).toHaveLength(before);
    });
});
