import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it } from "vitest";

import { simulateMouse } from "../../../../TestUtils/simulateClick.ts";
import { liveThemeVars, TestApp } from "../../../../TestUtils/TestApp.ts";
import { QuickInputComponent } from "../../browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputService } from "../../browser/parts/quickinput/quickInputService.ts";
import type { IWireQuickPickUpdate } from "../common/wireTypes.ts";

import { QuickInputExtensionAdapter } from "./quickInputExtensionAdapter.ts";

function setup() {
    const component = new QuickInputComponent();
    const body = new BodyElement();
    const testApp = TestApp.create(body, new Size(60, 16));
    component.attachHost(body);
    const adapter = new QuickInputExtensionAdapter(new QuickInputService(component));
    const screen = (): string => {
        testApp.render();
        return testApp.backend.screenToString();
    };
    return {
        testApp,
        screen,
        update: (changes: Omit<IWireQuickPickUpdate, "handle">): void => {
            adapter.updateQuickPick({ handle: 5, ...changes }, () => undefined);
        },
        find: (label: string): Point => {
            const lines = screen().split("\n");
            const y = lines.findIndex((row) => row.includes(label));
            if (y < 0) throw new Error(`no "${label}" on screen`);
            return new Point(lines[y].indexOf(label), y);
        },
    };
}

describe("[api:QuickInput.enabled] the frame and the wheel of a disabled quick input", () => {
    it("dims the Back button as the other title buttons, and lights it again once enabled", () => {
        const { update, find, screen, testApp } = setup();
        update({
            visible: true,
            title: "Save",
            buttons: [
                { handle: -1, icon: "arrow-left" },
                { handle: 0, tooltip: "Top" },
            ],
        });
        const colorOf = (label: string): number => testApp.backend.getFgAt(find(label));
        const dim = liveThemeVars().disabledForeground;
        const back = colorOf("←");
        expect(back).not.toBe(dim);

        update({ enabled: false });
        expect(colorOf("Top")).toBe(dim);
        expect(colorOf("←")).toBe(dim);
        expect(colorOf("Save")).toBe(back);
        update({ buttons: [] });
        expect(screen()).toContain("┤ Save ├");
        update({ buttons: [{ handle: -1, icon: "arrow-left" }] });

        update({ enabled: true });
        expect(colorOf("←")).toBe(back);
    });

    it("the wheel does not scroll the list until it is enabled", () => {
        const { update, find, screen, testApp } = setup();
        const items = Array.from({ length: 60 }, (_, handle) => ({ handle, label: `item-${String(handle)}.` }));
        update({ visible: true, items });
        const { x, y } = find("item-1.");
        update({ enabled: false });
        const before = screen();
        simulateMouse(testApp, "scroll-down", x, y, { button: "none" });
        expect(screen()).toBe(before);

        update({ enabled: true });
        simulateMouse(testApp, "scroll-down", x, y, { button: "none" });
        expect(screen()).not.toContain("item-1.");
    });
});
