import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it } from "vitest";

import { simulateClick, simulateMouse } from "../../../../TestUtils/simulateClick.ts";
import { liveThemeVars, TestApp } from "../../../../TestUtils/TestApp.ts";
import { StaticProductIconService } from "../../../platform/theme/common/productIconService.ts";
import { QuickInputComponent } from "../../browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputService } from "../../browser/parts/quickinput/quickInputService.ts";
import type { IWireQuickInputButton, IWireQuickPickEvent, IWireQuickPickUpdate } from "../common/wireTypes.ts";

import { QuickInputExtensionAdapter } from "./quickInputExtensionAdapter.ts";

const BACK: IWireQuickInputButton = { handle: -1, icon: "arrow-left" };
const ONE_ITEM = [{ handle: 0, label: "one" }];

/** Buttons are named by tooltips: a text is readable in a frame, a glyph is not. */
function text(handle: number, tooltip: string, rest: Partial<IWireQuickInputButton> = {}): IWireQuickInputButton {
    return { handle, tooltip, ...rest };
}

function setup(width = 60, nerdFont = false) {
    const component = new QuickInputComponent();
    const service = new QuickInputService(component);
    const body = new BodyElement();
    const testApp = TestApp.create(body, new Size(width, 16));
    component.attachHost(body);
    const adapter = new QuickInputExtensionAdapter(service, new StaticProductIconService(nerdFont));
    const events: IWireQuickPickEvent[] = [];
    const update = (changes: Omit<IWireQuickPickUpdate, "handle">): void => {
        adapter.updateQuickPick({ handle: 5, ...changes }, (event) => events.push(event));
    };
    /** The lines of the picker, without the empty screen around it. */
    const lines = (): string[] => {
        testApp.render();
        const rows = testApp.backend.screenToString().split("\n");
        return rows.map((row) => row.trim()).filter((row) => row !== "");
    };
    const find = (label: string): Point => {
        testApp.render();
        const rows = testApp.backend.screenToString().split("\n");
        const y = rows.findIndex((row) => row.includes(label));
        if (y < 0) throw new Error(`no "${label}" on screen`);
        return new Point(rows[y].indexOf(label), y);
    };
    const click = (label: string, button: "left" | "right" = "left"): void => {
        const at = find(label);
        simulateClick(testApp, at.x, at.y, button);
    };
    const backgroundOf = (label: string): number => {
        return testApp.backend.getBgAt(find(label));
    };
    const triggers = (): IWireQuickPickEvent[] => events.filter((event) => event.kind === "triggerButton");
    return { component, service, body, testApp, events, update, lines, find, click, backgroundOf, triggers };
}

describe("quick input buttons: layout", () => {
    it("[api:QuickPick.buttons] [api:QuickInputButton.location] title buttons on the right of the border, Input at the end of the field, Inline after it, each in array order", () => {
        const { update, lines } = setup(44);
        update({
            visible: true,
            title: "Pick",
            value: "query",
            buttons: [
                text(0, "in1", { location: 3 }),
                text(1, "ti1"),
                BACK,
                text(3, "il1", { location: 2 }),
                text(4, "ti2", { location: 1 }),
                text(5, "in2", { location: 3 }),
                text(6, "il2", { location: 2 }),
            ],
            items: ONE_ITEM,
        });
        expect(lines()[0]).toMatch(/^╭─+┤ ← Pick ├─+┤ ti1 {2}ti2 ├╮$/u);
        expect(lines()[0]).toHaveLength(40);
        expect(lines()[1]).toMatch(/^│ query +in1 {2}in2 {2}il1 {2}il2 {2}│$/u);
    });

    it("[api:InputBox.buttons] the input box draws the same, without a title too", () => {
        const { update, lines } = setup(44);
        update({
            inputBox: true,
            visible: true,
            value: "v",
            buttons: [text(0, "Title"), text(1, "End", { location: 3 })],
        });
        expect(lines()[0]).toMatch(/^╭─+┤ Title ├╮$/u);
        expect(lines()[1]).toMatch(/^│ v +End {2}│$/u);
    });

    it("[api:QuickInputButton.iconPath] an icon is its glyph; an image and an unknown icon are the tooltip on one line; with neither there is no button", () => {
        const { update, lines } = setup();
        update({
            visible: true,
            buttons: [
                { handle: 0, icon: "refresh", tooltip: "Refresh" },
                { handle: 1, tooltip: "Show\n all " },
                { handle: 2, icon: "no-such-icon", tooltip: "Unknown" },
                { handle: 3, icon: "no-such-icon" },
                { handle: 4 },
            ],
        });
        const glyph = new StaticProductIconService(false).codicon("refresh");
        expect(glyph).not.toBe("");
        expect(lines()[0]).toContain(`┤ ${glyph}  Show all  Unknown ├╮`);
    });

    it("the title keeps its own color", () => {
        const { update, find, testApp } = setup();
        update({ visible: true, title: "Pick", buttons: [text(0, "One")] });
        const color = liveThemeVars()["quickPick.titleForeground"];
        expect(testApp.backend.getFgAt(find("Pick"))).toBe(color);
        expect(testApp.backend.getFgAt(find("One"))).not.toBe(color);
    });

    it("the glyph follows the icon set", () => {
        const { update, lines } = setup(60, true);
        update({ visible: true, buttons: [{ handle: 0, icon: "refresh" }] });
        expect(lines()[0]).toContain(`┤ ${new StaticProductIconService(true).codicon("refresh")} ├╮`);
    });

    it("a title button that does not fit beside the title is left out whole, a narrower one after it stays", () => {
        const { update, lines } = setup(44);
        update({ visible: true, title: "x".repeat(16), buttons: [BACK, text(1, "Too wide a button"), text(2, "ok")] });
        expect(lines()[0]).toMatch(/┤ ← x{16} ├─+┤ ok ├╮$/u);

        // Each fits alone, not both.
        update({ title: "x".repeat(8), buttons: [text(1, "first"), text(2, "second")] });
        expect(lines()[0]).toMatch(/┤ x{8} ├─+┤ first ├╮$/u);

        update({ title: "x".repeat(60), buttons: [BACK, text(2, "ok")] });
        expect(lines()[0]).toMatch(/┤ ← x+… ├─?╮$/u);
    });

    it("a line stays between the title and the buttons, to the last free column", () => {
        const { update, lines } = setup(44);
        const width = 40;
        const title = "x".repeat(20);
        // Centered: the label of 22 starts at column 9, its right cap is at 31.
        const free = width - 2 - 31 - 2;
        update({ visible: true, title, buttons: [text(0, "b".repeat(free - 3))] });
        expect(lines()[0]).toContain(`┤ ${title} ├─┤ ${"b".repeat(free - 3)} ├╮`);
        update({ buttons: [text(0, "b".repeat(free - 2))] });
        expect(lines()[0]).not.toContain("b");
    });

    it("buttons leave the query ten columns", () => {
        const { update, lines } = setup(44);
        // 36 columns between the paddings, and a label has a space on each side.
        update({ visible: true, value: "abcdefghi", buttons: [text(0, "n".repeat(24), { location: 3 })] });
        expect(lines()[1]).toBe(`│ abcdefghi  ${"n".repeat(24)}  │`);
        update({ buttons: [text(0, "n".repeat(25), { location: 3 })] });
        expect(lines()[1]).not.toContain("n");
        update({ buttons: [text(0, "n".repeat(20), { location: 3 }), text(1, "inline", { location: 2 })] });
        expect(lines()[1]).toContain("n".repeat(20));
        expect(lines()[1]).not.toContain("inline");
    });

    it("new buttons of an open picker repaint at once", () => {
        const { update, lines } = setup();
        update({ visible: true, buttons: [text(0, "One"), text(1, "Two")] });
        expect(lines()[0]).toContain("One  Two");
        update({ buttons: [text(0, "Three")] });
        expect(lines()[0]).toContain("┤ Three ├╮");
        expect(lines()[0]).not.toContain("Two");
        update({ buttons: [] });
        expect(lines()[0]).toMatch(/^╭─+╮$/u);
    });

    it("the next show on the shared widget has no buttons", () => {
        const { update, lines, service } = setup();
        update({ visible: true, buttons: [text(0, "One"), text(1, "End", { location: 3 })] });
        void service.input({ title: "Plain" });
        expect(lines()[0]).toContain("Plain");
        expect(lines().join()).not.toMatch(/One|End/u);
    });
});

describe("quick input buttons: clicks", () => {
    it("[api:QuickPick.onDidTriggerButton] [api:InputBox.onDidTriggerButton] each location reports its own button; the picker stays open and nothing is accepted", () => {
        for (const inputBox of [false, true]) {
            const { update, click, events, component, testApp } = setup();
            update({
                inputBox,
                visible: true,
                title: "Pick",
                buttons: [BACK, text(1, "Title"), text(2, "Line", { location: 2 }), text(3, "End", { location: 3 })],
                items: ONE_ITEM,
            });
            events.length = 0;
            for (const label of ["Title", "Line", "End", "←"]) click(label);
            for (const location of ["title", "inline", "input"]) {
                expect(testApp.querySelector(`#quickInput-${location}-buttons`)).not.toBeNull();
            }
            expect(events.map((event) => ("button" in event ? event.button : event.kind))).toEqual([1, 2, 3, -1]);
            expect(component.isOpen()).toBe(true);
        }
    });

    it("the click is consumed and typing still goes to the query", () => {
        const { update, click, body, testApp, component } = setup();
        const consumed: boolean[] = [];
        body.addEventListener("click", (event) => consumed.push(event.defaultPrevented));
        update({ visible: true, buttons: [text(0, "Refresh")] });
        click("Refresh");
        testApp.sendKey("a");
        expect(consumed).toEqual([true]);
        expect(component.view.getQuery()).toBe("a");
    });

    it("the right button and a click beside the button do nothing", () => {
        const { update, click, triggers } = setup();
        update({ visible: true, title: "Pick", buttons: [text(0, "Refresh")] });
        click("Refresh", "right");
        click("Pick");
        expect(triggers()).toEqual([]);
    });

    it("an update between the press and the release does not lose the click", () => {
        const { update, find, testApp, triggers } = setup();
        update({ visible: true, title: "Pick", buttons: [text(0, "Refresh")] });
        const at = find("Refresh");
        simulateMouse(testApp, "press", at.x, at.y);
        update({ items: ONE_ITEM, buttons: [text(0, "Refresh")] });
        simulateMouse(testApp, "release", at.x, at.y);
        expect(triggers()).toHaveLength(1);
    });
});

describe("quick input buttons: toggles", () => {
    it("[api:QuickInputButton.toggle] a click switches the look and reports the new state; other buttons keep theirs", () => {
        const { update, click, backgroundOf, triggers } = setup();
        update({
            visible: true,
            title: "Pick",
            buttons: [
                text(0, "Case", { location: 3, checked: false }),
                text(1, "Word", { location: 3, checked: true }),
                text(2, "Plain", { location: 3 }),
            ],
        });
        const off = backgroundOf("Pick");
        const on = backgroundOf("Word");
        expect(on).not.toBe(off);
        expect(backgroundOf("Plain")).toBe(off);
        expect(backgroundOf("Case")).toBe(off);

        click("Case");
        expect(backgroundOf("Case")).toBe(on);
        expect(backgroundOf("Word")).toBe(on);
        click("Case");
        expect(backgroundOf("Case")).toBe(off);
        click("Plain");
        expect(backgroundOf("Plain")).toBe(off);

        expect(triggers()).toEqual([
            { handle: 5, kind: "triggerButton", button: 0, checked: true },
            { handle: 5, kind: "triggerButton", button: 0, checked: false },
            { handle: 5, kind: "triggerButton", button: 2, checked: undefined },
        ]);
    });

    it("the extension switches a toggle by assigning the buttons again, and the state outlives a hide", () => {
        const { update, click, backgroundOf } = setup();
        const toggle = (checked: boolean) => [text(0, "Case", { checked }), text(1, "Plain")];
        update({ visible: true, buttons: toggle(false) });
        const off = backgroundOf("Case");
        update({ buttons: toggle(true) });
        expect(backgroundOf("Case")).not.toBe(off);
        update({ buttons: toggle(false) });
        expect(backgroundOf("Case")).toBe(off);

        click("Case");
        update({ visible: false });
        update({ visible: true });
        expect(backgroundOf("Case")).not.toBe(off);
        expect(backgroundOf("Plain")).toBe(off);
    });
});
