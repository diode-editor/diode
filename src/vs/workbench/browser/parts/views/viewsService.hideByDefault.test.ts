import { BoxConstraints, Size } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it } from "vitest";

import { SIDEBAR_VIEWS_STATE } from "../../../common/stateKeys.ts";

import type { IViewsHarness } from "./viewsService.testUtils.ts";
import { makeViewsHarness, testView } from "./viewsService.testUtils.ts";
import type { IViewDescriptor } from "./viewsService.ts";

/** Upstream's Explorer shape: Open Editors (hidden by default) above the file tree. */
function explorer(options: { attach?: boolean; editorsFirst?: boolean } = {}): IViewsHarness {
    const h = makeViewsHarness();
    h.service.registerContainer({ id: "explorer", title: "EXPLORER", location: "sidebar" });
    const editors = testView("openEditors", "explorer", 0, { hideByDefault: true });
    const files = testView("files", "explorer", 10);
    for (const view of options.editorsFirst === true ? [editors, files] : [files, editors]) {
        h.service.registerView(view);
    }
    if (options.attach !== false) h.service.attachContainer("explorer");
    return h;
}

describe("ViewsService — hideByDefault", () => {
    it("the section starts hidden: the container is merged and the menu lists it unchecked", () => {
        const h = explorer();

        expect(h.paneView("explorer").getPaneIds()).toEqual(["files"]);
        expect(h.service.isViewVisible("openEditors")).toBe(false);
        expect(h.service.getContainerViews("explorer")).toEqual([
            { id: "openEditors", title: "OPENEDITORS", visible: false, canToggleVisibility: true },
            { id: "files", title: "FILES", visible: true, canToggleVisibility: true },
        ]);
    });

    it("registered alone first, it still yields to the other section once that one arrives", () => {
        const h = explorer({ editorsFirst: true });

        expect(h.paneView("explorer").getPaneIds()).toEqual(["files"]);
    });

    it("alone in its container it is shown: a container never has zero sections", () => {
        const h = makeViewsHarness();
        h.service.registerContainer({ id: "explorer", title: "EXPLORER", location: "sidebar" });
        h.service.registerView(testView("openEditors", "explorer", 0, { hideByDefault: true }));
        h.service.attachContainer("explorer");

        expect(h.paneView("explorer").getPaneIds()).toEqual(["openEditors"]);
    });

    it("showing it is stored, and the stored choice beats the default on the next start", () => {
        const first = explorer();
        first.service.setViewVisible("openEditors", true);
        expect(first.paneView("explorer").getPaneIds()).toEqual(["openEditors", "files"]);
        const saved = first.stored.get(SIDEBAR_VIEWS_STATE.key);
        expect(saved).toMatchObject({ explorer: { hidden: [], visible: ["openEditors"] } });

        const next = explorer();
        next.stored.set(SIDEBAR_VIEWS_STATE.key, saved);
        next.service.restoreViewsState();
        expect(next.paneView("explorer").getPaneIds()).toEqual(["openEditors", "files"]);
    });

    it("hiding it again is stored too: the next start keeps it hidden", () => {
        const first = explorer();
        first.service.setViewVisible("openEditors", true);
        first.service.setViewVisible("openEditors", false);
        const saved = first.stored.get(SIDEBAR_VIEWS_STATE.key) as Record<string, object>;
        expect(saved.explorer).not.toHaveProperty("visible");

        const next = explorer();
        next.service.setViewVisible("openEditors", true);
        next.stored.set(SIDEBAR_VIEWS_STATE.key, saved);
        next.service.restoreViewsState();
        expect(next.paneView("explorer").getPaneIds()).toEqual(["files"]);
    });

    it("a store from before the section existed (no visible list) keeps it hidden", () => {
        const h = explorer();
        h.stored.set(SIDEBAR_VIEWS_STATE.key, { explorer: { collapsed: {}, weights: {}, hidden: [] } });

        h.service.restoreViewsState();

        expect(h.paneView("explorer").getPaneIds()).toEqual(["files"]);
    });

    it("a store hiding everything brings back the regular section, not the hidden-by-default one", () => {
        const h = explorer();
        h.stored.set(SIDEBAR_VIEWS_STATE.key, { explorer: { collapsed: {}, weights: {}, hidden: ["files"] } });

        h.service.restoreViewsState();

        expect(h.paneView("explorer").getPaneIds()).toEqual(["files"]);
    });

    it("re-registering the view keeps the user's choice", () => {
        const h = explorer();
        h.service.setViewVisible("openEditors", true);

        h.service.registerView(testView("openEditors", "explorer", 0, { hideByDefault: true }));

        expect(h.service.isViewVisible("openEditors")).toBe(true);
    });

    it("content bounds set while the section is hidden apply once it is shown", () => {
        const h = explorer();
        h.service.setViewContentBounds("openEditors", { min: 4, max: 4 });
        h.service.setViewVisible("openEditors", true);

        const view = h.paneView("explorer");
        view.layout(BoxConstraints.tight(new Size(30, 22)));
        const state = view.inspectState() as { panes: { id: string; bodyHeight: number }[] };
        expect(state.panes.map((pane) => [pane.id, pane.bodyHeight])).toEqual([
            ["openEditors", 4],
            ["files", 13], // 22 − 2 headers − 3 lines − 4
        ]);
    });

    it("content bounds set before the container is attached apply once it is", () => {
        const h = explorer({ attach: false });
        h.service.setViewVisible("openEditors", true);
        h.service.setViewContentBounds("openEditors", { min: 4, max: 4 });
        h.service.attachContainer("explorer");

        const view = h.paneView("explorer");
        view.layout(BoxConstraints.tight(new Size(30, 22)));
        const state = view.inspectState() as { panes: { id: string; bodyHeight: number }[] };
        expect(state.panes.map((pane) => [pane.id, pane.bodyHeight])).toEqual([
            ["openEditors", 4],
            ["files", 13], // 22 − 2 headers − 3 lines − 4
        ]);
    });

    it("a regular section registered later is shown", () => {
        const h = explorer();

        h.service.registerView(testView("outline", "explorer", 20));

        expect(h.service.isViewVisible("outline")).toBe(true);
    });

    it("a hidden file tree stays hidden while another regular section shows", () => {
        const h = explorer();
        h.service.registerView(testView("outline", "explorer", 20));
        h.stored.set(SIDEBAR_VIEWS_STATE.key, { explorer: { collapsed: {}, weights: {}, hidden: ["files"] } });

        h.service.restoreViewsState();

        expect(h.paneView("explorer").getPaneIds()).toEqual(["outline"]);
    });

    it("a section without the flag is not affected by the visible list", () => {
        const h = explorer();
        h.stored.set(SIDEBAR_VIEWS_STATE.key, {
            explorer: { collapsed: {}, weights: {}, hidden: [], visible: [] },
        });

        h.service.restoreViewsState();

        expect(h.service.isViewVisible("files")).toBe(true);
    });
});

/** A container built and restored over `stored`, like a window start. */
function extContainer(views: readonly IViewDescriptor[], stored?: unknown): IViewsHarness {
    const h = makeViewsHarness();
    if (stored !== undefined) h.stored.set(SIDEBAR_VIEWS_STATE.key, stored);
    h.service.registerContainer({ id: "ext", title: "EXT", location: "sidebar", isDefault: true });
    for (const view of views) h.service.registerView(view);
    h.service.attachRegisteredContainers();
    h.service.restoreViewsState();
    return h;
}

/** `x` and `y` come and go like extension views behind a `when`; `a` is always there. */
function conditional(stored?: unknown): IViewsHarness {
    return extContainer([testView("a", "ext", 0)], stored);
}

const HIDDEN_X = testView("x", "ext", 1, { hideByDefault: true, canMoveView: true });
const REGULAR_Y = testView("y", "ext", 2);

describe("ViewsService — the choice about a view that comes and goes", () => {
    it("a section the user showed is shown when it comes back", () => {
        const h = conditional();
        h.service.registerView(HIDDEN_X);
        expect(h.service.isViewVisible("x")).toBe(false);
        h.service.setViewVisible("x", true);

        h.service.unregisterView("x");
        h.service.registerView(HIDDEN_X);

        expect(h.paneView("ext").getPaneIds()).toEqual(["a", "x"]);
    });

    it("a section the user hid stays hidden when it comes back", () => {
        const h = conditional();
        h.service.registerView(REGULAR_Y);
        h.service.setViewVisible("y", false);

        h.service.unregisterView("y");
        h.service.registerView(REGULAR_Y);

        expect(h.paneView("ext").getPaneIds()).toEqual(["a"]);
    });

    it("both choices reach a view registered after a restart, even if the state was saved while it was away", () => {
        const first = conditional();
        first.service.registerView(HIDDEN_X);
        first.service.registerView(REGULAR_Y);
        first.service.setViewVisible("x", true);
        first.service.setViewVisible("y", false);
        first.service.unregisterView("x");
        first.service.unregisterView("y");
        first.service.registerView(testView("z", "ext", 3));
        first.service.setViewVisible("z", false);

        const next = conditional(first.stored.get(SIDEBAR_VIEWS_STATE.key));
        next.service.registerView(HIDDEN_X);
        next.service.registerView(REGULAR_Y);

        expect(next.paneView("ext").getPaneIds()).toEqual(["a", "x"]);
    });

    it("a section that cannot be toggled ignores a stored hidden", () => {
        const h = conditional({ ext: { collapsed: {}, weights: {}, hidden: ["y"] } });

        h.service.registerView({ ...REGULAR_Y, canToggleVisibility: false });

        expect(h.service.isViewVisible("y")).toBe(true);
    });

    it("a view registered before the containers are built takes nothing from the store of another window", () => {
        const h = makeViewsHarness();
        h.stored.set(SIDEBAR_VIEWS_STATE.key, { ext: { collapsed: {}, weights: {}, hidden: [], visible: ["x"] } });
        h.service.registerContainer({ id: "ext", title: "EXT", location: "sidebar", isDefault: true });
        h.service.registerView(testView("a", "ext", 0));
        h.service.registerView(HIDDEN_X);
        // The project's own store opens between the registration and the build.
        h.stored.clear();

        h.service.attachRegisteredContainers();

        expect(h.paneView("ext").getPaneIds()).toEqual(["a"]);
    });

    it("a section moved to another container stays shown there after a restart", () => {
        const two = (stored?: ReadonlyMap<string, unknown>): IViewsHarness => {
            const h = makeViewsHarness();
            for (const [key, value] of stored ?? []) h.stored.set(key, value);
            for (const id of ["ext", "other"]) {
                h.service.registerContainer({ id, title: id.toUpperCase(), location: "sidebar" });
                h.service.registerView(testView(`${id}.a`, id, 0));
            }
            h.service.registerView(testView("other.b", "other", 5));
            h.service.registerView(HIDDEN_X);
            h.service.attachRegisteredContainers();
            h.service.restoreViewsState();
            return h;
        };
        const first = two();
        // The target has a stored state of its own that knows nothing about the view.
        first.service.setViewVisible("other.b", false);
        first.service.setViewVisible("x", true);
        first.service.moveViewsToContainer(["x"], "other");

        const next = two(first.stored);
        expect(next.paneView("other").getPaneIds()).toEqual(["other.a", "x"]);

        // Hidden there, it stays hidden when registered anew.
        next.service.setViewVisible("x", false);
        next.service.unregisterView("x");
        next.service.registerView(HIDDEN_X);
        expect(next.paneView("other").getPaneIds()).toEqual(["other.a"]);

        // Back home, the choice made there before the move still holds after another restart.
        next.service.resetViewLocation("x");
        expect(two(next.stored).paneView("ext").getPaneIds()).toEqual(["ext.a", "x"]);
    });
});

describe("ViewsService — the section shown for want of others", () => {
    function allHidden(stored?: unknown): IViewsHarness {
        return extContainer([HIDDEN_X, testView("w", "ext", 3, { hideByDefault: true })], stored);
    }

    it("is the first one, and yields as soon as a regular section arrives", () => {
        const h = allHidden();
        expect(h.paneView("ext").getPaneIds()).toEqual(["x"]);

        h.service.registerView(REGULAR_Y);
        expect(h.paneView("ext").getPaneIds()).toEqual(["y"]);

        h.service.unregisterView("y");
        expect(h.paneView("ext").getPaneIds()).toEqual(["x"]);
    });

    it("gives way to the next one when it goes away itself, and comes back hidden", () => {
        const h = allHidden();
        h.service.unregisterView("x");
        expect(h.paneView("ext").getPaneIds()).toEqual(["w"]);

        h.service.registerView(REGULAR_Y);
        h.service.registerView(HIDDEN_X);
        expect(h.paneView("ext").getPaneIds()).toEqual(["y"]);
    });

    it("stays when the user shows another section next to it", () => {
        const h = allHidden();
        h.service.setViewVisible("w", true);
        expect(h.paneView("ext").getPaneIds()).toEqual(["x", "w"]);

        h.service.registerView(REGULAR_Y);
        expect(h.paneView("ext").getPaneIds()).toEqual(["x", "y", "w"]);
    });

    it("an attempt to hide it is not a choice to keep it: it still yields to a regular section", () => {
        const h = allHidden();
        h.service.setViewVisible("x", false);
        expect(h.paneView("ext").getPaneIds()).toEqual(["x"]);

        h.service.registerView(REGULAR_Y);
        expect(h.paneView("ext").getPaneIds()).toEqual(["y"]);
    });

    it("does not replace the last section the user left: that one cannot be hidden", () => {
        const h = extContainer([testView("a", "ext", 0), REGULAR_Y]);
        h.service.setViewVisible("a", false);
        h.service.setViewVisible("y", false);
        expect(h.paneView("ext").getPaneIds()).toEqual(["y"]);
    });

    it("stays once the user opened it", () => {
        const h = allHidden();
        h.service.openView("x");
        h.service.registerView(REGULAR_Y);
        expect(h.paneView("ext").getPaneIds()).toEqual(["x", "y"]);
    });

    it("is not stored as the user's choice", () => {
        const h = allHidden();
        // A collapsed state change saves the container without touching visibility.
        h.paneView("ext").onDidChangeState?.();
        const saved = h.stored.get(SIDEBAR_VIEWS_STATE.key) as Record<string, object>;
        expect(saved.ext).toMatchObject({ hidden: ["x", "w"] });
        expect(saved.ext).not.toHaveProperty("visible");

        const next = allHidden(saved);
        next.service.registerView(REGULAR_Y);
        expect(next.paneView("ext").getPaneIds()).toEqual(["y"]);
    });
});

describe("ViewsService — onDidShowView of a section that joins its container", () => {
    function events(h: IViewsHarness): string[] {
        const shown: string[] = [];
        h.service.onDidShowView((id) => shown.push(id));
        return shown;
    }

    it("a section shown in a container on screen is announced once, the others are not repeated", () => {
        const h = conditional();
        h.service.registerView(HIDDEN_X);
        const shown = events(h);

        h.service.setViewVisible("x", true);

        expect(shown).toEqual(["x"]);
    });

    it("in a container off screen it is announced when the container is shown", () => {
        const h = conditional();
        h.service.registerContainer({ id: "bg", title: "BG", location: "sidebar" });
        h.service.registerView(testView("bg.a", "bg", 0));
        h.service.registerView(testView("bg.x", "bg", 1, { hideByDefault: true }));
        h.service.attachContainer("bg");
        const shown = events(h);

        h.service.setViewVisible("bg.x", true);
        expect(shown).toEqual([]);

        h.showViewlet("bg");
        expect(shown).toEqual(["bg.a", "bg.x"]);
    });

    it("a panel container being built announces its section once", () => {
        const h = conditional();
        h.panelService.setVisible(true);
        h.service.registerContainer({ id: "tab", title: "TAB", location: "panel" });
        h.service.registerView(testView("tab.a", "tab", 0));
        const shown = events(h);

        h.service.attachContainer("tab");

        expect(shown).toEqual(["tab.a"]);
    });
});
