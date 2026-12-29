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
