import { Size } from "@tuidom/core/common/geometryPromitives";
import type { BodyElement } from "@tuidom/elements/body/bodyElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    fakeSource,
    type IFakeSource,
    type IFixture,
    item,
    mount,
} from "../../../../TestUtils/extensionTreeViewFixture.ts";
import { createManagedHover } from "../../../../TestUtils/managedHover.ts";
import { lateRowHover } from "../../../../TestUtils/rowHover.ts";
import { simulateClick, simulateMouse } from "../../../../TestUtils/simulateClick.ts";
import { flushMicrotasks } from "../../../../TestUtils/timing.ts";
import type { ICancellationToken } from "../../../base/common/cancellation.ts";
import { CODICON_GLYPHS } from "../../../base/common/codicons.generated.ts";
import type { ManagedHoverService } from "../../services/hover/browser/managedHoverService.ts";
import type { IWireTreeItem } from "../common/treeViewWireTypes.ts";

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});

afterEach(() => {
    vi.useRealTimers();
});

const LINKS: IWireTreeItem["tooltip"] = { value: "see [docs](https://example.com)" };

interface IHoverFixture extends IFixture {
    readonly hover: ManagedHoverService;
    moveTo(row: number, x?: number): void;
    advance(ms: number): void;
    /** The screen with the popup drawn over it. */
    screen(): string[];
    /** `y` of the popup's frame, or `null` when closed. */
    popupTop(): number | null;
}

async function setup(
    rows: readonly IWireTreeItem[],
    height = 8,
    resolve?: IFakeSource["resolve"],
): Promise<IHoverFixture> {
    const source = fakeSource({ "": rows });
    source.resolve = resolve;
    // The service needs the app `mount` makes: the callbacks run on mouse events, after both exist.
    const fixture = mount(source, {
        host: {
            hover: lateRowHover(() => hover),
        },
    });
    const hover = createManagedHover(fixture.app.root, fixture.app.backend);
    fixture.app.backend.resize(new Size(40, height));
    fixture.tree.setVisible(true);
    await fixture.settle();
    fixture.app.render();
    return {
        ...fixture,
        hover,
        moveTo: (row, x = 4) => {
            simulateMouse(fixture.app, "move", x, row);
            fixture.app.render();
        },
        advance: (ms) => {
            vi.advanceTimersByTime(ms);
            fixture.app.render();
        },
        screen: () => {
            fixture.app.render();
            return fixture.app.backend.screenToString().split("\n");
        },
        popupTop: () => (hover.isOpen() ? hover.view.globalPosition.y : null),
    };
}

describe("ExtensionTreeView — the hovered row's tooltip", () => {
    it("[api:TreeItem.tooltip] a string appears under the row after workbench.hover.delay and goes with the mouse", async () => {
        const h = await setup([item("a", "alpha", { tooltip: "Plain **tip**" }), item("b", "beta")]);

        h.moveTo(0, 6);
        h.advance(499);
        expect(h.screen().join("\n")).not.toContain("Plain");
        h.advance(1);

        const lines = h.screen();
        expect(lines[0]).toContain("alpha");
        expect(lines[1].indexOf("╭")).toBe(6);
        expect(lines[2]).toContain("Plain **tip**");

        h.moveTo(7);
        expect(h.screen().join("\n")).not.toContain("Plain");
        expect(h.screen().join("\n")).toContain("beta");
    });

    it("[api:TreeItem.tooltip] markdown loses its markup, `$(icon)` is a glyph with supportThemeIcons", async () => {
        const value = "**Bold** $(check) [docs](https://example.com)";
        const h = await setup([
            item("a", "alpha", { tooltip: { value, supportThemeIcons: true } }),
            item("b", "beta", { tooltip: { value: "$(check) plain" } }),
        ]);

        h.moveTo(0);
        h.advance(500);
        expect(h.screen().join("\n")).toContain(`Bold ${CODICON_GLYPHS.check} docs`);

        // Left of the popup: with a link in it, it would keep the mouse.
        h.moveTo(1, 1);
        expect(h.screen().join("\n")).toContain("$(check) plain");
    });

    it.each([
        ["no tooltip is the label", {}, "alpha"],
        ["an empty string is no hover", { tooltip: "" }, null],
        ["a resource without a tooltip is its path", { resourceUri: "u:/a" }, "path-of(u:/a)"],
        ["a resource with a tooltip shows it", { resourceUri: "file:///w/a.ts", tooltip: "tip" }, "tip"],
    ])("[api:TreeItem.tooltip] %s", async (_name, extra, shown) => {
        const h = await setup([item("a", "alpha", extra)]);

        h.moveTo(0);
        h.advance(1000);

        expect(h.hover.isOpen()).toBe(shown !== null);
        if (shown !== null) expect(h.screen()[2]).toContain(`│ ${shown} `);
    });

    it("without room below the popup opens above the row, which stays visible", async () => {
        const rows = Array.from({ length: 6 }, (_, i) => item(String(i), `row${String(i)}`, { tooltip: "one\ntwo" }));
        const h = await setup(rows, 6);

        h.moveTo(5);
        h.advance(500);

        const lines = h.screen();
        expect(h.popupTop()).toBe(1);
        expect(lines[2]).toContain("one");
        expect(lines[5]).toContain("row5");
    });

    it("the popup opens at the mouse's last column on the row", async () => {
        const h = await setup([item("a", "alpha")]);

        h.moveTo(0, 3);
        h.advance(300);
        h.moveTo(0, 9);
        h.advance(200);

        expect(h.hover.view.globalPosition.x).toBe(9);
    });

    it("the next row under the popup takes over at once: a plain popup lets the mouse through", async () => {
        const h = await setup([item("a", "alpha", { tooltip: "tip A" }), item("b", "beta", { tooltip: "tip B" })]);
        h.moveTo(0);
        h.advance(500);

        h.moveTo(1, 5);

        expect(h.screen().join("\n")).toContain("tip B");
        expect(h.screen().join("\n")).not.toContain("tip A");
        expect(h.popupTop()).toBe(2);
    });

    it("a tooltip with links takes the mouse; off it the popup closes after 200 ms", async () => {
        const h = await setup([item("a", "alpha", { tooltip: LINKS }), item("b", "beta")]);
        h.moveTo(0);
        h.advance(500);

        h.moveTo(2, 6);
        h.advance(1000);
        expect(h.screen().join("\n")).toContain("see docs");

        h.moveTo(7);
        h.advance(199);
        expect(h.hover.isOpen()).toBe(true);
        h.advance(1);
        expect(h.hover.isOpen()).toBe(false);
    });

    it("a press on the row closes the popup until the mouse enters another row", async () => {
        const h = await setup([item("a", "alpha"), item("b", "beta")]);
        h.moveTo(0);
        h.advance(500);

        simulateClick(h.app, 4, 0);
        h.moveTo(0, 6);
        h.advance(1000);
        expect(h.hover.isOpen()).toBe(false);

        h.moveTo(1);
        h.advance(500);
        expect(h.hover.isOpen()).toBe(true);
    });

    it("scrolling closes the popup, a pending one too", async () => {
        const rows = Array.from({ length: 20 }, (_, i) => item(String(i), `row${String(i)}`));
        const h = await setup(rows);
        h.moveTo(1);
        h.advance(500);

        simulateMouse(h.app, "scroll-down", 4, 1, { button: "none" });
        expect(h.hover.isOpen()).toBe(false);

        h.advance(1000);
        h.moveTo(2);
        h.advance(300);
        simulateMouse(h.app, "scroll-down", 4, 2, { button: "none" });
        h.advance(1000);
        expect(h.hover.isOpen()).toBe(false);
    });

    it.each([
        ["onDidChangeTreeData of the root", (h: IHoverFixture) => void h.tree.refresh(undefined)],
        ["onDidChangeTreeData of the row", (h: IHoverFixture) => void h.tree.refresh([item("a", "alpha")])],
        [
            "hiding the section",
            (h: IHoverFixture) => {
                h.tree.setVisible(false);
            },
        ],
        [
            "disposing the tree",
            (h: IHoverFixture) => {
                h.tree.dispose();
            },
        ],
    ])("%s closes the popup, a sticky one too", async (_name, act) => {
        const h = await setup([item("a", "alpha", { tooltip: LINKS })]);
        h.moveTo(0);
        h.advance(500);
        expect(h.hover.isOpen()).toBe(true);

        act(h);
        expect(h.hover.isOpen()).toBe(false);

        await h.settle();
        h.advance(1000);
        expect(h.hover.isOpen()).toBe(false);
    });

    it.each([
        ["of the root", (h: IHoverFixture) => h.tree.refresh(undefined)],
        ["of the row", (h: IHoverFixture) => h.tree.refresh([item("a", "alpha")])],
    ])("after onDidChangeTreeData %s the next move on the same row opens the popup again", async (_name, refresh) => {
        const h = await setup([item("a", "alpha", { tooltip: "tip A" }), item("b", "beta")]);
        h.moveTo(0);
        h.advance(500);
        expect(h.hover.isOpen()).toBe(true);

        void refresh(h);
        await h.settle();
        h.advance(1000);
        expect(h.hover.isOpen()).toBe(false);

        h.moveTo(0, 6);
        h.advance(500);
        expect(h.hover.isOpen()).toBe(true);
    });

    it("after a refresh only the first move hovers the row anew: the ones after it do not restart the delay", async () => {
        const h = await setup([item("a", "alpha", { tooltip: "tip A" })]);
        h.moveTo(0);
        await h.tree.refresh(undefined);

        h.moveTo(0, 5);
        h.advance(300);
        h.moveTo(0, 6);
        h.advance(200);

        expect(h.hover.isOpen()).toBe(true);
    });

    it("after a refresh a move off the rows opens nothing", async () => {
        const h = await setup([item("a", "alpha", { tooltip: "tip A" })]);
        h.moveTo(0);
        h.moveTo(5);
        await h.tree.refresh(undefined);

        h.moveTo(6);
        h.advance(1000);

        expect(h.hover.isOpen()).toBe(false);
    });

    it("without a hover service the mouse comes over a row and leaves it with no popup and no error", async () => {
        const { app, tree, settle } = mount(fakeSource({ "": [item("a", "alpha", { tooltip: "tip A" })] }));
        tree.setVisible(true);
        await settle();
        app.render();

        expect(() => {
            simulateMouse(app, "move", 4, 0);
        }).not.toThrow();
        expect(() => {
            simulateMouse(app, "move", 4, 5);
        }).not.toThrow();
        app.render();
        expect(app.backend.screenToString()).not.toContain("tip A");
    });

    it("the keyboard moves the cursor without opening a popup and closes an open one", async () => {
        const h = await setup([item("a", "alpha"), item("b", "beta")]);
        h.tree.focus();
        h.app.sendKey("ArrowDown");
        h.advance(1000);
        expect(h.hover.isOpen()).toBe(false);

        h.moveTo(0);
        h.advance(500);
        h.app.sendKey("ArrowDown");
        expect(h.hover.isOpen()).toBe(false);
    });
});

interface IAsked {
    readonly handle: string;
    readonly token: ICancellationToken;
    answer(tooltip: IWireTreeItem["tooltip"]): Promise<void>;
    fail(err: unknown): Promise<void>;
}

/** A provider with `resolveTreeItem`: the test answers each request itself. */
async function setupLazy(rows: readonly IWireTreeItem[]): Promise<IHoverFixture & { readonly asked: IAsked[] }> {
    const asked: IAsked[] = [];
    const resolve: IFakeSource["resolve"] = (handle, token) =>
        new Promise((answer, reject) => {
            asked.push({
                handle,
                token,
                answer: async (tooltip) => {
                    answer({ tooltip });
                    await flushMicrotasks(10);
                },
                fail: async (err) => {
                    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the RPC may reject with anything
                    reject(err);
                    await flushMicrotasks(10);
                },
            });
        });
    return { ...(await setup(rows, 8, resolve)), asked };
}

describe("ExtensionTreeView — a tooltip resolved on hover", () => {
    it("[api:TreeDataProvider.resolveTreeItem] is asked for after workbench.hover.delay and shown when it arrives", async () => {
        const h = await setupLazy([item("a", "alpha", { resourceUri: "file:///w/a.ts" })]);
        h.moveTo(0);
        h.advance(499);
        expect(h.asked).toEqual([]);
        h.advance(1);
        expect(h.asked.map(({ handle }) => handle)).toEqual(["a"]);
        h.advance(1000);
        expect(h.hover.isOpen()).toBe(false);

        await h.asked[0].answer("resolved");

        expect(h.screen()[2]).toContain("│ resolved ");
        h.moveTo(7);
        expect(h.screen().join("\n")).not.toContain("resolved");
    });

    it("[api:TreeDataProvider.resolveTreeItem] a resolved tooltip with links takes the mouse", async () => {
        const h = await setupLazy([item("a", "alpha"), item("b", "beta")]);
        h.moveTo(0);
        h.advance(500);
        await h.asked[0].answer(LINKS);

        h.moveTo(2, 6);
        h.advance(1000);

        expect(h.screen().join("\n")).toContain("see docs");
    });

    it("[api:TreeDataProvider.resolveTreeItem] the mouse gone first cancels the token, a late answer shows nothing, the next visit asks again", async () => {
        const h = await setupLazy([item("a", "alpha")]);
        h.moveTo(0);
        h.advance(500);
        expect(h.asked[0].token.isCancellationRequested).toBe(false);

        h.moveTo(7);
        expect(h.asked[0].token.isCancellationRequested).toBe(true);
        await h.asked[0].answer("late");
        expect(h.hover.isOpen()).toBe(false);

        h.moveTo(0);
        h.advance(500);
        expect(h.asked).toHaveLength(2);
        await h.asked[1].answer("tip");
        expect(h.screen().join("\n")).toContain("tip");
    });

    it("[api:TreeDataProvider.resolveTreeItem] the next row's request replaces the first: only its answer is shown", async () => {
        const h = await setupLazy([item("a", "alpha"), item("b", "beta")]);
        h.moveTo(0);
        h.advance(500);
        h.moveTo(1);
        h.advance(500);
        expect(h.asked.map(({ handle }) => handle)).toEqual(["a", "b"]);

        await h.asked[1].answer("tip B");
        await h.asked[0].answer("tip A");

        expect(h.screen().join("\n")).toContain("tip B");
        expect(h.screen().join("\n")).not.toContain("tip A");
    });

    it.each([
        [
            "a press on the row",
            (h: IHoverFixture) => {
                simulateClick(h.app, 4, 0);
            },
        ],
        ["a refresh of the tree", (h: IHoverFixture) => void h.tree.refresh(undefined)],
    ])("[api:TreeDataProvider.resolveTreeItem] %s cancels the request", async (_name, act) => {
        const h = await setupLazy([item("a", "alpha")]);
        h.moveTo(0);
        h.advance(500);

        act(h);
        expect(h.asked[0].token.isCancellationRequested).toBe(true);
        await h.asked[0].answer("late");

        expect(h.hover.isOpen()).toBe(false);
    });

    it("[api:TreeDataProvider.resolveTreeItem] no tooltip in the answer is no popup, not even the label", async () => {
        const h = await setupLazy([item("a", "alpha")]);
        h.moveTo(0);
        h.advance(500);
        await h.asked[0].answer(undefined);
        h.advance(1000);

        expect(h.hover.isOpen()).toBe(false);
    });

    it("[api:TreeDataProvider.resolveTreeItem] no tooltip in the answer for a row with a resource is its title", async () => {
        const h = await setupLazy([item("a", "alpha", { resourceUri: "file:///w/a.ts" })]);
        h.moveTo(0);
        h.advance(500);
        await h.asked[0].answer(undefined);

        expect(h.screen()[2]).toContain("path-of(file:///w/a.ts)");
    });

    it.each([
        ["a string", "own", true],
        ["an empty string", "", false],
    ])(
        "[api:TreeDataProvider.resolveTreeItem] %s from getTreeItem is not asked about",
        async (_name, tooltip, open) => {
            const h = await setupLazy([item("a", "alpha", { tooltip })]);
            h.moveTo(0);
            h.advance(500);

            expect(h.asked).toEqual([]);
            expect(h.hover.isOpen()).toBe(open);
        },
    );

    it("[api:TreeDataProvider.resolveTreeItem] a resolved row is not asked about again until it is refreshed", async () => {
        const h = await setupLazy([item("a", "alpha"), item("b", "beta", { tooltip: "tip B" })]);
        h.moveTo(0);
        h.advance(500);
        await h.asked[0].answer("tip A");
        h.moveTo(1);
        h.moveTo(0);
        h.advance(500);
        expect(h.screen().join("\n")).toContain("tip A");
        expect(h.asked).toHaveLength(1);

        await h.tree.refresh([item("a", "alpha")]);
        h.moveTo(0, 6);
        h.advance(500);
        expect(h.asked).toHaveLength(2);
    });

    it("[api:TreeDataProvider.resolveTreeItem] an answer that a refresh overtook does not stay on the row", async () => {
        const h = await setupLazy([item("a", "alpha")]);
        h.tree.focus();
        h.app.sendKey("Enter");
        await h.tree.refresh([item("a", "alpha")]);
        await h.asked[0].answer("stale");

        h.moveTo(0);
        h.advance(500);
        expect(h.asked).toHaveLength(2);
    });

    it("[api:TreeDataProvider.resolveTreeItem] a cancelled request that fails is no Output line", async () => {
        const h = await setupLazy([item("a", "alpha")]);
        h.moveTo(0);
        h.advance(500);
        h.moveTo(7);
        await h.asked[0].fail(new Error("Canceled"));
        expect(h.logged).toEqual([]);
    });

    it("[api:TreeDataProvider.resolveTreeItem] a failure is an Output line and no popup, the tree lives on", async () => {
        const h = await setupLazy([item("a", "alpha")]);
        h.moveTo(0);
        h.advance(500);
        await h.asked[0].fail(new Error("boom"));

        expect(h.logged).toEqual(['tree view "test.view": boom']);
        expect(h.hover.isOpen()).toBe(false);
        expect(h.screen()[0]).toContain("alpha");
    });
});
