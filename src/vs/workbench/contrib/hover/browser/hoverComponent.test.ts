import { Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it } from "vitest";

import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { testLayoutService } from "../../../../../TestUtils/testLayoutService.ts";

import { HoverComponent } from "./hoverComponent.ts";

describe("HoverComponent — popup overlay session", () => {
    it("creates a hidden session on the root view's layer right in the constructor", () => {
        const body = new BodyElement();
        const component = new HoverComponent(testLayoutService(body));
        // The id is a contract for the inspector and e2e tree queries.
        expect(component.view.id).toBe("hoverWidget");
        expect(body.overlayLayer.querySelector("#hoverWidget")).toBe(component.view);
        expect(component.isOpen()).toBe(false);
        expect(body.overlayLayer.hasVisibleItems()).toBe(false);
        component.dispose();
    });

    it("openAt opens the session, close closes it", () => {
        const component = new HoverComponent(testLayoutService());

        component.setBlocks(["const answer: number"]);
        expect(component.isOpen()).toBe(false);

        component.openAt({ screenX: 5, screenY: 5 }, true);
        expect(component.isOpen()).toBe(true);

        // A repeated close is idempotent.
        component.close();
        expect(component.isOpen()).toBe(false);
        component.close();
        expect(component.isOpen()).toBe(false);

        component.dispose();
    });

    it("openAt anchors the popup on every show: its border is right above the row, or right below it", () => {
        const body = new BodyElement();
        const app = TestApp.create(body, new Size(80, 24));
        const component = new HoverComponent(testLayoutService(body));
        component.setBlocks(["const answer: number"]);

        component.openAt({ screenX: 10, screenY: 5 }, true);
        app.render();
        expect(component.view.globalPosition.x).toBe(10);
        expect(component.view.globalPosition.y + component.view.layoutSize.height).toBe(5);

        // Showing again while the popup is open re-anchors to the new anchor.
        component.openAt({ screenX: 20, screenY: 8 }, false);
        app.render();
        expect(component.view.globalPosition.x).toBe(20);
        expect(component.view.globalPosition.y).toBe(9);

        component.dispose();
    });

    it("in a narrow terminal the text wraps, and the popup still ends right above the row", () => {
        const body = new BodyElement();
        const app = TestApp.create(body, new Size(30, 24));
        const component = new HoverComponent(testLayoutService(body));
        component.setBlocks(["word ".repeat(13)]);

        component.openAt({ screenX: 10, screenY: 12 }, true);
        app.render();
        expect(component.view.layoutSize.width).toBe(30);
        expect(component.view.layoutSize.height).toBeGreaterThan(3);
        expect(component.view.globalPosition.y + component.view.layoutSize.height).toBe(12);

        component.dispose();
    });

    it("distanceTo is in cells from the nearest cell of the popup", () => {
        const body = new BodyElement();
        const app = TestApp.create(body, new Size(80, 24));
        const component = new HoverComponent(testLayoutService(body));
        component.setBlocks(["const answer: number"]);
        component.openAt({ screenX: 10, screenY: 10 }, true);
        app.render();
        const { x, y } = component.view.globalPosition;
        const right = x + component.view.layoutSize.width - 1;
        const bottom = y + component.view.layoutSize.height - 1;

        expect(component.distanceTo(x, y)).toBe(0);
        expect(component.distanceTo(right, bottom)).toBe(0);
        expect(component.distanceTo(x - 1, y)).toBe(1);
        expect(component.distanceTo(right + 2, y)).toBe(2);
        expect(component.distanceTo(x, y - 1)).toBe(1);
        expect(component.distanceTo(x, bottom + 2)).toBe(2);
        expect(component.distanceTo(right + 3, bottom + 4)).toBe(5);

        component.dispose();
    });

    it("dispose closes a live session", () => {
        const component = new HoverComponent(testLayoutService());
        component.setBlocks(["text"]);
        component.openAt({ screenX: 1, screenY: 1 }, true);
        expect(component.isOpen()).toBe(true);

        component.dispose();
        expect(component.isOpen()).toBe(false);
    });
});
