import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import { InputElement } from "@tuidom/elements/inputbox/inputElement";
import { VStackElement } from "@tuidom/elements/layout/vStackElement";
import { describe, expect, it, vi } from "vitest";

import { simulateClick } from "../../../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";

import { QuickInputComponent } from "./quickInputComponent.ts";

function setup() {
    const fields = new VStackElement();
    const [first, second] = [new InputElement(), new InputElement()];
    for (const field of [first, second]) fields.addChild(field, { width: 40, height: 3 });
    const testApp = TestApp.createWithContent(fields, new Size(80, 24));
    const host = testApp.root;
    const component = new QuickInputComponent();
    component.attachHost(host);
    const returnFocus = vi.fn();
    component.returnFocus = returnFocus;
    first.focus();
    const open = (): void => {
        component.view.ignoreFocusOut = true;
        component.show();
        testApp.render();
    };
    const active = (): TUIElement | null => testApp.focusedElement;
    return { component, testApp, host, fields, first, second, open, active, returnFocus };
}

describe("QuickInputComponent — focus", () => {
    it("hasFocus: only while open and focused", () => {
        const { component, second, open } = setup();
        expect(component.hasFocus()).toBe(false);
        open();
        expect(component.hasFocus()).toBe(true);
        second.focus();
        expect(component.isOpen()).toBe(true);
        expect(component.hasFocus()).toBe(false);
        component.view.focus();
        component.hide();
        expect(component.hasFocus()).toBe(false);
        expect(new QuickInputComponent().hasFocus()).toBe(false);
    });

    it("closing gives the focus back to what had it last, not to what had it on open", () => {
        const { component, first, second, open, active, returnFocus } = setup();
        open();
        component.hide();
        expect(active()).toBe(first);

        open();
        second.focus();
        component.view.focus();
        component.hide();
        expect(active()).toBe(second);
        expect(returnFocus).not.toHaveBeenCalled();
    });

    it("a picker that a click closes gives the focus back to what had it on open", () => {
        const { component, first, second, open, active } = setup();
        open();
        component.view.ignoreFocusOut = false;
        second.focus();
        component.view.focus();
        component.hide();
        expect(active()).toBe(first);
    });

    it("a click outside closes a picker nobody asked to stay", () => {
        const { component, testApp } = setup();
        component.show();
        testApp.render();
        simulateClick(testApp, 79, 23);
        expect(component.isOpen()).toBe(false);
    });

    it("closing leaves a focus moved elsewhere alone", () => {
        const { component, second, open, active, returnFocus } = setup();
        open();
        second.focus();
        component.hide();
        expect(active()).toBe(second);
        expect(returnFocus).not.toHaveBeenCalled();
    });

    it("an overlay that borrowed the focus does not get it back", () => {
        const { component, host, first, open, active } = setup();
        open();
        const dialog = new InputElement();
        host.overlayLayer.addItem(dialog, new Point(0, 0), true);
        dialog.focus();
        component.view.focus();
        component.hide();
        expect(active()).toBe(first);
    });

    it("a picker opened from an overlay gives the focus back to it", () => {
        const { component, host, open, active } = setup();
        const widget = new InputElement();
        host.overlayLayer.addItem(widget, new Point(0, 0), true);
        widget.focus();
        open();
        component.hide();
        expect(active()).toBe(widget);
    });

    it.each(["removed", "hidden with its parent", "absent"])("the previous element is %s: returnFocus", (how) => {
        const { component, host, fields, first, open, returnFocus } = setup();
        if (how === "absent") host.focusManager!.setFocus(null);
        open();
        if (how === "removed") fields.replaceChildren([]);
        if (how === "hidden with its parent") fields.hidden = true;
        component.hide();
        expect(returnFocus).toHaveBeenCalledTimes(1);
    });

    it("the focus lost to nowhere counts as the picker's", () => {
        const { component, host, first, open, active } = setup();
        open();
        host.focusManager!.setFocus(null);
        component.hide();
        expect(active()).toBe(first);
    });

    it("Escape elsewhere spares only a picker that stays open", () => {
        const { component, testApp, second, open } = setup();
        open();
        second.focus();
        testApp.sendKey("Escape");
        expect(component.isOpen()).toBe(true);

        component.view.ignoreFocusOut = false;
        testApp.sendKey("Escape");
        expect(component.isOpen()).toBe(false);
    });

    it("a click on the picker's border focuses its field", () => {
        const { component, testApp, second, open } = setup();
        open();
        second.focus();
        const { x, y } = component.view.globalPosition;
        simulateClick(testApp, x + 3, y);
        expect(component.hasFocus()).toBe(true);
        expect(component.isOpen()).toBe(true);
    });
});
