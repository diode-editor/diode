import { Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it } from "vitest";

import { TestApp } from "../../../../../TestUtils/TestApp.ts";

import { QuickInputComponent } from "./quickInputComponent.ts";
import { QuickInputService } from "./quickInputService.ts";
import { BACK, pickOne, showQuickPickFlow } from "./quickPickFlow.ts";
import type { QuickPickSessionItem } from "./quickPickSession.ts";

function setup() {
    const component = new QuickInputComponent();
    const service = new QuickInputService(component);
    const body = new BodyElement();
    const testApp = TestApp.create(body, new Size(80, 24));
    component.attachHost(body);
    return { service, component, testApp };
}

const FRUITS: QuickPickSessionItem[] = [{ label: "apple" }, { label: "banana" }, { label: "cherry" }];

describe("quick pick flow", () => {
    it("Enter resolves the active row and closes the picker", async () => {
        const { service, component, testApp } = setup();
        const picked = pickOne(service, { placeholder: "Fruit", items: FRUITS });
        expect(component.isOpen()).toBe(true);
        testApp.sendKey("ArrowDown");
        testApp.sendKey("Enter");
        expect(await picked).toEqual({ label: "banana" });
        expect(component.isOpen()).toBe(false);
    });

    it("canSelectMany resolves the checked rows; the preselected ones start checked", async () => {
        const { service, testApp } = setup();
        const picked = showQuickPickFlow(service, {
            items: FRUITS,
            canSelectMany: true,
            selectedItems: [FRUITS[0], FRUITS[2]],
        });
        testApp.sendKey("ArrowDown");
        testApp.sendKey(" ");
        testApp.sendKey("Enter");
        expect(await picked).toEqual([FRUITS[2]]);
    });

    it("Back resolves BACK; pickOne turns it into undefined", async () => {
        const { service, component } = setup();
        const flow = showQuickPickFlow(service, { items: FRUITS, back: true });
        component.view.goBack();
        expect(await flow).toBe(BACK);
        expect(component.isOpen()).toBe(false);

        const one = pickOne(service, { items: FRUITS, back: true });
        component.view.goBack();
        expect(await one).toBeUndefined();
    });

    it("Escape and another picker taking over resolve undefined", async () => {
        const { service, testApp } = setup();
        const escaped = pickOne(service, { items: FRUITS });
        testApp.sendKey("Escape");
        expect(await escaped).toBeUndefined();

        const replaced = pickOne(service, { items: FRUITS });
        void pickOne(service, { items: FRUITS });
        expect(await replaced).toBeUndefined();
    });
});
