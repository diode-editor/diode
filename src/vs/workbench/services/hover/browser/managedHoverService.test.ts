import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createManagedHover } from "../../../../../TestUtils/managedHover.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";

import type { IManagedHoverTarget, ManagedHoverService } from "./managedHoverService.ts";

// The mouse over a real owner is tested with the owners: `statusBarHover*.test.ts`, `extensionTreeView.hover.test.ts`.

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});

afterEach(() => {
    vi.useRealTimers();
});

function setup(): { hover: ManagedHoverService; screen: () => string; box: () => { top: number; height: number } } {
    const body = new BodyElement();
    const app = TestApp.create(body, new Size(40, 12));
    const hover = createManagedHover(body, app.backend);
    const screen = (): string => {
        app.render();
        return app.backend.screenToString();
    };
    return {
        hover,
        screen,
        box: () => {
            app.render();
            return { top: hover.view.globalPosition.y, height: hover.view.layoutSize.height };
        },
    };
}

function target(content: string, y = 0): IManagedHoverTarget {
    return { content, anchor: () => new Point(0, y) };
}

const TALL = Array.from({ length: 30 }, (_, i) => `line ${String(i)}`).join("\n");

describe("ManagedHoverService — several owners", () => {
    it("a report about a target that is no longer the current one is ignored", () => {
        const { hover, screen } = setup();
        const old = target("old tip");
        const current = target("current tip");
        hover.enter(old);
        hover.enter(current);
        vi.advanceTimersByTime(500);
        expect(screen()).toContain("current tip");

        hover.leave(old);
        hover.hide(old);
        old.content = "old tip, changed";
        hover.update(old);
        hover.leave(null);
        hover.hide(null);

        expect(screen()).toContain("current tip");
        hover.hide(current);
        expect(hover.isOpen()).toBe(false);
    });

    it("an update of the current target before it is shown opens nothing early", () => {
        const { hover, screen } = setup();
        const current = target("before");
        hover.enter(current);

        current.content = "after";
        hover.update(current);
        expect(hover.isOpen()).toBe(false);

        vi.advanceTimersByTime(500);
        expect(screen()).toContain("after");
    });
});

describe("ManagedHoverService — a tall popup takes the larger side and never the target's row", () => {
    it.each([
        ["below a row near the top", 2, { top: 3, height: 9 }],
        ["above a row near the bottom", 9, { top: 0, height: 9 }],
        ["up to 0.9 of the screen", 11, { top: 1, height: 10 }],
    ])("%s", (_name, y, expected) => {
        const { hover, box } = setup();
        hover.enter(target(TALL, y));
        vi.advanceTimersByTime(500);

        expect(box()).toEqual(expected);
    });
});

describe("ManagedHoverService — a target of its own rows, above first", () => {
    it.each([
        ["right above the target with just enough room", true, 3, 1, 0],
        ["below the target's last row without it", true, 2, 2, 4],
        ["above a target of several rows", true, 5, 3, 2],
        ["below by default with just enough room", false, 7, 2, 9],
        ["above the target's first row when there is none below", false, 7, 3, 4],
    ])("%s", (_name, above, y, rows, top) => {
        const { hover, box } = setup();
        hover.enter({ ...target("tip", y), rows, above });
        vi.advanceTimersByTime(500);

        expect(box()).toEqual({ top, height: 3 });
    });

    it("the height is limited by the room outside the target's rows", () => {
        const { hover, box } = setup();
        hover.enter({ ...target(TALL, 4), rows: 2, above: true });
        vi.advanceTimersByTime(500);

        expect(box()).toEqual({ top: 6, height: 6 });
    });
});

describe("ManagedHoverService — content of text and links", () => {
    it("the text is literal; the popup outlives the mouse leaving the target only with a link in it", () => {
        const { hover, screen } = setup();
        const linked: IManagedHoverTarget = { ...target(""), content: [{ label: "*Open*", href: "x" }, " (click)"] };
        hover.enter(linked);
        vi.advanceTimersByTime(500);
        expect(screen()).toContain("*Open* (click)");
        hover.leave(linked);
        expect(hover.isOpen()).toBe(true);
        vi.advanceTimersByTime(200);
        expect(hover.isOpen()).toBe(false);

        const plain: IManagedHoverTarget = { ...target(""), content: ["just text"] };
        hover.enter(plain);
        vi.advanceTimersByTime(500);
        expect(screen()).toContain("just text");
        hover.leave(plain);
        expect(hover.isOpen()).toBe(false);
    });

    it("the content gone while the mouse is on the popup closes it", () => {
        const { hover } = setup();
        const linked: IManagedHoverTarget = { ...target(""), content: [{ label: "Open", href: "x" }] };
        hover.enter(linked);
        vi.advanceTimersByTime(500);
        hover.leave(linked);
        linked.content = undefined;
        hover.update(linked);
        expect(hover.isOpen()).toBe(false);
    });

    it("a click on a link goes to the target's handler instead of the opener", () => {
        const body = new BodyElement();
        const app = TestApp.create(body, new Size(40, 12));
        const opener = { open: vi.fn() };
        const hover = createManagedHover(body, app.backend, undefined, undefined, opener);
        const linkHandler = vi.fn();
        hover.enter({ ...target(""), content: [{ label: "Open", href: "the link" }], linkHandler });
        vi.advanceTimersByTime(500);
        app.render();

        hover.view.onDidClickLink!({ label: "Open", href: "the link" });

        expect(linkHandler.mock.calls).toEqual([["the link"]]);
        expect(opener.open).not.toHaveBeenCalled();
    });
});
