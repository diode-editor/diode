import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { simulateClick, simulateMouse } from "../../../../TestUtils/simulateClick.ts";
import { liveThemeVars, TestApp } from "../../../../TestUtils/TestApp.ts";
import { SPINNER_FRAMES } from "../../../platform/progress/common/progressService.ts";
import { QuickInputComponent } from "../../browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputService } from "../../browser/parts/quickinput/quickInputService.ts";
import { NULL_THEME_COLOR_RESOLVER } from "../common/iThemeColorResolver.ts";
import type { IWireQuickPickEvent, IWireQuickPickUpdate } from "../common/wireTypes.ts";

import { QuickInputExtensionAdapter } from "./quickInputExtensionAdapter.ts";

function setup() {
    const component = new QuickInputComponent();
    const service = new QuickInputService(component);
    const body = new BodyElement();
    const testApp = TestApp.create(body, new Size(60, 16));
    component.attachHost(body);
    const adapter = new QuickInputExtensionAdapter(service, undefined, {
        ...NULL_THEME_COLOR_RESOLVER,
        resolve: (id) => liveThemeVars()[id],
    });
    const events: IWireQuickPickEvent[] = [];
    const update = (changes: Omit<IWireQuickPickUpdate, "handle">, handle = 5): void => {
        adapter.updateQuickPick({ handle, ...changes }, (event) => events.push(event));
    };
    const rows = (): string[] => {
        testApp.render();
        return testApp.backend.screenToString().split("\n");
    };
    const find = (label: string): Point => {
        const lines = rows();
        const y = lines.findIndex((row) => row.includes(label));
        if (y < 0) throw new Error(`no "${label}" on screen`);
        return new Point(lines[y].indexOf(label), y);
    };
    return {
        component,
        service,
        testApp,
        events,
        update,
        find,
        /** The row with the field. */
        field: (): string => rows()[find("╭").y + 1],
        spinner: (): string | undefined => SPINNER_FRAMES.find((glyph) => rows().join("").includes(glyph)),
        colorOf: (label: string): number => testApp.backend.getFgAt(find(label)),
        click: (label: string, button: "left" | "right" = "left"): void => {
            const { x, y } = find(label);
            simulateClick(testApp, x, y, button);
        },
        hover: (label: string): void => {
            const { x, y } = find(label);
            simulateMouse(testApp, "move", x, y);
        },
        press: (...keys: string[]): void => {
            for (const key of keys) testApp.sendKey(key);
        },
    };
}

/** Past the frame that the last change has asked for. */
function runningTimers(): number {
    vi.advanceTimersByTime(50);
    return vi.getTimerCount();
}

const ITEMS = [
    { handle: 0, label: "alpha", description: "first" },
    { handle: 1, label: "beta", description: "second" },
];

describe("[api:QuickInput.busy] the spinner of a busy quick input", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it.each([true, false])("appears after 800 ms, turns, and goes away at once (input box: %s)", (inputBox) => {
        const { update, spinner } = setup();
        update({ inputBox, visible: true });
        vi.advanceTimersByTime(900);
        expect(spinner()).toBeUndefined();
        update({ busy: true });
        vi.advanceTimersByTime(799);
        expect(spinner()).toBeUndefined();
        vi.advanceTimersByTime(1);
        expect(spinner()).toBe(SPINNER_FRAMES[0]);
        vi.advanceTimersByTime(100);
        expect(spinner()).toBe(SPINNER_FRAMES[1]);
        vi.advanceTimersByTime(100 * (SPINNER_FRAMES.length - 1));
        expect(spinner()).toBe(SPINNER_FRAMES[0]);

        update({ busy: false });
        expect(spinner()).toBeUndefined();
        vi.advanceTimersByTime(5000);
        expect(spinner()).toBeUndefined();

        update({ busy: true });
        vi.advanceTimersByTime(799);
        expect(spinner()).toBeUndefined();
        vi.advanceTimersByTime(1);
        expect(spinner()).toBe(SPINNER_FRAMES[0]);
    });

    it("another change does not start the delay over, and a short work shows nothing", () => {
        const { update, spinner } = setup();
        update({ visible: true, busy: true });
        vi.advanceTimersByTime(500);
        update({ items: ITEMS });
        vi.advanceTimersByTime(300);
        expect(spinner()).toBeDefined();

        update({ busy: false });
        update({ busy: true });
        vi.advanceTimersByTime(500);
        update({ busy: false });
        vi.advanceTimersByTime(5000);
        expect(spinner()).toBeUndefined();
    });

    it("stands at the end of the field left of its buttons, and moves neither the text nor them", () => {
        const { update, field, testApp, find } = setup();
        update({
            visible: true,
            busy: true,
            value: "query",
            buttons: [
                { handle: 0, tooltip: "End", location: 3 },
                { handle: 1, tooltip: "Beside", location: 2 },
            ],
        });
        const before = field();
        vi.advanceTimersByTime(800);
        const at = before.indexOf(" End ") - 1;
        expect(field()).toBe(before.slice(0, at) + SPINNER_FRAMES[0] + before.slice(at + 1));
        expect(testApp.backend.getFgAt(new Point(at, find("End").y))).toBe(liveThemeVars().descriptionForeground);

        update({ busy: false });
        expect(field()).toBe(before);
    });

    it("a closed picker counts nothing, and a shown one starts the delay over", () => {
        const { update, spinner } = setup();
        update({ visible: true, busy: true });
        vi.advanceTimersByTime(900);
        update({ visible: false });
        expect(runningTimers()).toBe(0);

        update({ visible: true });
        vi.advanceTimersByTime(799);
        expect(spinner()).toBeUndefined();
        vi.advanceTimersByTime(1);
        expect(spinner()).toBeDefined();
    });

    it("does not reach the next owner of the widget, and stops with the workbench", () => {
        const { update, spinner, service, component } = setup();
        update({ visible: true, busy: true });
        vi.advanceTimersByTime(900);
        void service.input({ prompt: "Next" });
        vi.advanceTimersByTime(900);
        expect(spinner()).toBeUndefined();

        update({ visible: true });
        component.dispose();
        expect(runningTimers()).toBe(0);
    });
});

describe("[api:QuickInput.enabled] a disabled quick input", () => {
    const BUTTONS = [
        { handle: -1, icon: "arrow-left" },
        { handle: 0, tooltip: "Top" },
        { handle: 1, tooltip: "End", location: 3, checked: false },
        { handle: 2, tooltip: "Beside", location: 2 },
    ];

    it("ignores typing, paste, the arrows, Enter, Back, the mouse and the commands; on again, all is as it was", () => {
        const { update, service, testApp, events, click, hover, press, find, component } = setup();
        update({ visible: true, title: "Save", value: "a", items: ITEMS, buttons: BUTTONS });
        update({ activeItems: [1] });
        update({ enabled: false });
        events.length = 0;
        const before = component.view.inspectState();
        expect(before).toMatchObject({ enabled: false });
        const active = find("beta");
        const background = testApp.backend.getBgAt(active);

        press("x", "Backspace", "ArrowUp", "ArrowDown", "PageUp", "Enter", "Alt+ArrowLeft", " ");
        testApp.backend.sendPaste("pasted");
        for (const label of ["alpha", "←", "Top", "End", "Beside", "│ a"]) click(label);
        click("alpha", "right");
        click("alpha");
        click("alpha");
        hover("alpha");
        service.acceptOpen();
        service.navigateOpen(false);
        service.backOpen();
        press("y");
        expect(events).toEqual([]);
        expect(component.view.inspectState()).toEqual(before);
        testApp.render();
        expect(testApp.backend.getBgAt(active)).toBe(background);

        update({ enabled: true });
        expect(component.view.inspectState()).not.toHaveProperty("enabled");
        expect(events).toEqual([]);
        press("Enter");
        click("Top");
        press("z");
        expect(events).toEqual([
            { handle: 5, kind: "changeSelection", items: [1] },
            { handle: 5, kind: "accept" },
            { handle: 5, kind: "triggerButton", button: 0, checked: undefined },
            { handle: 5, kind: "changeValue", value: "az" },
            { handle: 5, kind: "changeActive", items: [] },
        ]);
    });

    it("a multi-select keeps its checks", () => {
        const { update, service, events, click, press } = setup();
        update({ visible: true, canSelectMany: true, items: ITEMS, activeItems: [0], enabled: false });
        events.length = 0;
        press(" ", "Enter");
        click("beta");
        service.toggleOpen();
        expect(events).toEqual([]);
        update({ enabled: true });
        press(" ");
        expect(events).toEqual([{ handle: 5, kind: "changeSelection", items: [0] }]);
    });

    it("an input box opened disabled takes the keys once enabled, its value still selected", () => {
        const { update, events, press, field } = setup();
        update({ inputBox: true, visible: true, value: "draft", enabled: false });
        press("x", "Enter");
        expect(events).toEqual([{ handle: 5, kind: "changeValue", value: "draft" }]);
        expect(field()).toContain("draft");
        update({ enabled: true });
        press("n");
        expect(field()).toMatch(/^ *│ n +│/u);
    });

    it("Escape and the extension still close it, and the next owner is enabled", () => {
        const { update, service, events, press, component } = setup();
        update({ visible: true, enabled: false });
        press("Escape");
        expect(component.isOpen()).toBe(false);
        expect(events.at(-1)).toEqual({ handle: 5, kind: "hide" });

        update({ visible: true });
        update({ visible: false });
        expect(component.isOpen()).toBe(false);

        update({ visible: true });
        void service.input({ prompt: "Next" });
        press("o", "k");
        expect(component.view.getQuery()).toBe("ok");
    });

    it("dims the field, the rows, their icons and the buttons, and nothing else of the active row", () => {
        const { update, colorOf, find, testApp } = setup();
        const icon = { id: "git-branch", color: "charts.green" };
        update({
            visible: true,
            value: "typed",
            matchOnDescription: false,
            items: [{ handle: 0, label: "typed-item", description: "about", detail: "second line", icon }],
            buttons: BUTTONS,
        });
        const parts = ["typed ", "typed-item", "about", "second line", "Top", "End", "Beside"];
        const dim = liveThemeVars().disabledForeground;
        const enabled = parts.map(colorOf);
        expect(enabled).not.toContain(dim);
        const iconColor = (): number => {
            const { x, y } = find("typed-item");
            return testApp.backend.getFgAt(new Point(x - 2, y));
        };
        expect(iconColor()).toBe(liveThemeVars()["charts.green"]);
        const background = testApp.backend.getBgAt(find("typed-item"));

        update({ enabled: false });
        expect(parts.map(colorOf)).toEqual(parts.map(() => dim));
        expect(iconColor()).toBe(dim);
        expect(testApp.backend.getBgAt(find("typed-item"))).toBe(background);

        update({ enabled: true });
        expect(parts.map(colorOf)).toEqual(enabled);
    });
});
