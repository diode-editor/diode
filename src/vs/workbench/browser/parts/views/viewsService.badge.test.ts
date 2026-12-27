import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import type { MenuItemEntry } from "@tuidom/elements/menu/popupMenuElement";
import { PopupMenuElement } from "@tuidom/elements/menu/popupMenuElement";
import { describe, expect, it } from "vitest";

import { vars } from "../../../../../TestUtils/extensionTreeViewFixture.ts";
import { renderElement } from "../../../../../TestUtils/renderElement.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { codicon } from "../../../../base/common/codicons.ts";
import { StaticProductIconService } from "../../../../platform/theme/common/productIconService.ts";
import { PanelComponent } from "../panel/panelComponent.ts";

import { makeViewsHarness, testView } from "./viewsService.testUtils.ts";

const CLOUD = codicon("cloud");

/** `demo` has two sections, `solo` one (merged), `runs` is a panel tab. */
function harness() {
    const h = makeViewsHarness([], new StaticProductIconService(false));
    h.service.registerContainer({ id: "demo", title: "DEMO", location: "sidebar", icon: CLOUD, isDefault: true });
    h.service.registerView(testView("demo.a", "demo", 0, { canMoveView: true }));
    h.service.registerView(testView("demo.b", "demo", 1, { canMoveView: true, icon: codicon("bell") }));
    h.service.registerContainer({ id: "solo", title: "SOLO", location: "sidebar" });
    h.service.registerView(testView("solo.view", "solo", 0));
    h.service.registerContainer({ id: "runs", title: "RUNS", location: "panel" });
    h.service.registerView(testView("runs.view", "runs", 0));
    h.service.attachRegisteredContainers();
    const badge = (id: string): number | undefined => h.service.getViewContainers().find((c) => c.id === id)?.badge;
    const lines = (containerId: string): string[] =>
        renderElement(h.root(containerId), 30, 8, { themeVars: true }).screenToString().split("\n");
    return { ...h, badge, lines };
}

function panelTabs(h: ReturnType<typeof harness>, commands = h.commands): string {
    const panel = new PanelComponent(h.panelService, commands);
    return renderElement(panel.view, 60, 4, { themeVars: true }).screenToString().split("\n")[0];
}

describe("ViewsService.setViewBadge", () => {
    it("the views of a container add up in its header; the sections get no count", () => {
        const h = harness();
        h.service.setViewBadge("demo.a", 3);
        expect(h.lines("demo")[0]).toContain(" DEMO ▾  3 ");
        h.service.setViewBadge("demo.b", 4);
        expect(h.badge("demo")).toBe(7);
        const [header, ...sections] = h.lines("demo");
        expect(header).toContain(" DEMO ▾  7 ");
        expect(sections.join("\n")).toContain("DEMO.A");
        expect(sections.join("\n")).not.toMatch(/\d/u);

        h.service.setViewBadge("demo.a", 0);
        h.service.setViewBadge("demo.b", 0);
        expect(h.lines("demo")[0]).not.toMatch(/\d/u);
    });

    it("the only section of a container carries the count: its header is the container's", () => {
        const h = harness();
        h.service.setViewBadge("solo.view", 1500);
        expect(h.lines("solo")[0]).toContain(" SOLO.VIEW ▾  1K+ ");
        expect(h.badge("demo")).toBe(0);
    });

    it("hiding a section keeps its count, as upstream, and moves the sum to the section left alone", () => {
        const h = harness();
        h.service.setViewBadge("demo.a", 3);
        h.service.setViewBadge("demo.b", 4);
        h.service.setViewVisible("demo.b", false);
        expect(h.lines("demo")[0]).toContain(" DEMO.A ▾  7 ");
        h.service.setViewVisible("demo.b", true);
        expect(h.lines("demo")[0]).toContain(" DEMO ▾  7 ");
    });

    it("a panel container shows the count on its tab, live", () => {
        const h = harness();
        const panel = new PanelComponent(h.panelService, h.commands);
        const app = TestApp.createWithContent(panel.view, new Size(40, 4));
        const tabs = (): string => {
            app.render();
            return app.backend.screenToString().split("\n")[0];
        };
        expect(tabs()).not.toContain("5");
        h.service.setViewBadge("runs.view", 5);
        expect(tabs()).toContain(" RUNS  5 ");
        h.service.setViewBadge("runs.view", 0);
        expect(tabs()).not.toContain("5");
    });

    it("a moved view takes its count along, and back", () => {
        const h = harness();
        h.service.setViewBadge("demo.a", 3);
        h.service.setViewBadge("demo.b", 4);
        h.service.moveViewsToContainer(["demo.b"], "runs");
        expect([h.badge("demo"), h.badge("runs")]).toEqual([3, 4]);
        expect(h.lines("demo")[0]).toContain(" DEMO.A ▾  3 ");
        expect(panelTabs(h)).toContain(" RUNS  4 ");

        h.service.resetViewLocation("demo.b");
        expect([h.badge("demo"), h.badge("runs")]).toEqual([7, 0]);
        expect(panelTabs(h)).not.toContain("4");
    });

    it("a container moved to the panel or the secondary side bar shows the count on its tab there", () => {
        const h = harness();
        h.service.setViewBadge("solo.view", 9);
        h.service.moveViewContainerToLocation("solo", "panel");
        expect(panelTabs(h)).toContain(" SOLO  9 ");
        h.service.moveViewContainerToLocation("solo", "auxiliarybar");
        expect(h.auxiliaryBarService.getViews().map((view) => [view.id, view.badge])).toEqual([["solo", "9"]]);
    });

    it("a view that is not registered keeps its count for when it is", () => {
        const h = harness();
        h.service.setViewBadge("demo.late", 2);
        expect(h.badge("demo")).toBe(0);
        h.service.registerView(testView("demo.late", "demo", 2));
        expect(h.badge("demo")).toBe(2);
        h.service.unregisterView("demo.late");
        expect(h.badge("demo")).toBe(0);
        expect(h.lines("demo")[0]).not.toMatch(/\d/u);
        h.service.registerView(testView("demo.late", "demo", 2));
        expect(h.lines("demo")[0]).toContain(" DEMO ▾  2 ");
    });

    it("a count set before the containers are built is there once they are", () => {
        const h = makeViewsHarness([], new StaticProductIconService(false));
        h.service.registerContainer({ id: "demo", title: "DEMO", location: "sidebar", isDefault: true });
        h.service.registerView(testView("demo.a", "demo", 0));
        h.service.setViewBadge("demo.a", 6);
        h.service.attachRegisteredContainers();
        expect(renderElement(h.root("demo"), 30, 4, { themeVars: true }).screenToString()).toContain(" DEMO.A ▾  6 ");
    });
});

describe("ViewsService — container icons and counts in the switcher", () => {
    it("the open switcher lists icons before the names and counts on the right", () => {
        const h = harness();
        h.service.setViewBadge("demo.a", 3);
        h.header("demo")?.onSwitch?.({ screenX: 0, screenY: 0 });
        const menu = new PopupMenuElement([...(h.shown.at(-1)?.getEntries?.() ?? [])]);
        const screen = renderElement(menu, 30, 4, { themeVars: true });
        const rows = screen.screenToString().split("\n");
        const demo = rows.find((row) => row.includes("Demo")) ?? "";
        const solo = rows.find((row) => row.includes("Solo")) ?? "";
        expect(demo).toMatch(new RegExp(`● ${CLOUD.unicode} Demo\\s+3`, "u"));
        // The names stay in one column.
        expect(solo.indexOf("Solo")).toBe(demo.indexOf("Demo"));
        expect(solo).not.toMatch(/\d/u);
    });

    it("a generated container shows its view's icon, or the icon of the view's home container", () => {
        const h = harness();
        h.service.moveViewToLocation("demo.b", "sidebar");
        h.service.moveViewToLocation("demo.a", "sidebar");
        const icons = h.service.getViewContainers().map((c) => [c.title, c.icon]);
        expect(icons).toContainEqual(["DEMO.B", codicon("bell")]);
        expect(icons).toContainEqual(["DEMO.A", CLOUD]);
        expect(icons).toContainEqual(["SOLO", undefined]);
    });

    it("the header's count is drawn in the badge colors", () => {
        const h = harness();
        h.service.setViewBadge("demo.a", 3);
        const screen = renderElement(h.root("demo"), 30, 8, { themeVars: true });
        const x = screen.screenToString().split("\n")[0].indexOf(" 3 ") + 1;
        expect(screen.getBgAt(new Point(x, 0))).toBe(vars["badge.background"]);
    });

    it("the picked entry still opens its container", () => {
        const h = harness();
        h.header("demo")?.onSwitch?.({ screenX: 0, screenY: 0 });
        const entries = (h.shown.at(-1)?.getEntries?.() ?? []) as MenuItemEntry[];
        entries[1].onSelect?.();
        expect(h.shownViewlets.at(-1)).toEqual({ id: "solo", reveal: true, focus: true });
    });
});
