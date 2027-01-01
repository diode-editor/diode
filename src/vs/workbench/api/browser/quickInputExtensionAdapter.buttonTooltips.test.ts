import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createManagedHover, popupLine } from "../../../../TestUtils/managedHover.ts";
import { simulateClick, simulateMouse } from "../../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../../TestUtils/TestApp.ts";
import { StaticProductIconService } from "../../../platform/theme/common/productIconService.ts";
import { QuickInputComponent } from "../../browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputService } from "../../browser/parts/quickinput/quickInputService.ts";
import type { IWireQuickInputButton, IWireQuickPickUpdate } from "../common/wireTypes.ts";
import { QUICK_INPUT_BACK_HANDLE } from "../common/wireTypes.ts";

import { QuickInputExtensionAdapter } from "./quickInputExtensionAdapter.ts";

/** `workbench.hover.delay`'s default. */
const DELAY = 500;

const ICONS = new StaticProductIconService(true);
const REFRESH = ICONS.codicon("refresh");
const CLOSE = ICONS.codicon("close");
const PIN = ICONS.codicon("pin");

const BACK: IWireQuickInputButton = { handle: QUICK_INPUT_BACK_HANDLE };

function button(handle: number, icon: string, tooltip?: string, location?: number): IWireQuickInputButton {
    return { handle, icon, tooltip, location };
}

const removable = (label: string): { label: string; buttons: IWireQuickInputButton[] } => ({
    label,
    buttons: [button(0, "pin", `Pin ${label}`), button(1, "close", `Remove ${label}`)],
});

/** Tall, so that there is room for a popup above the picker. */
function setup(size = new Size(60, 40)) {
    const body = new BodyElement();
    const app = TestApp.create(body, size);
    const hover = createManagedHover(body, app.backend);
    const component = new QuickInputComponent();
    component.attachHover(hover);
    component.attachHost(body);
    const adapter = new QuickInputExtensionAdapter(new QuickInputService(component), ICONS);
    const update = (changes: Omit<IWireQuickPickUpdate, "handle" | "items">, items?: readonly object[]): void => {
        const wire = items?.map((item, handle) => ({ handle, label: "", ...item }));
        adapter.updateQuickPick(
            { handle: 5, ...changes, ...(wire === undefined ? {} : { items: wire }) },
            () => undefined,
        );
        app.render();
    };
    /** Of the text on the screen, the popup aside. */
    const find = (text: string): Point => {
        app.render();
        const lines = app.backend.screenToString().split("\n");
        const y = lines.findIndex((line) => line.includes(text));
        if (y < 0) throw new Error(`no "${text}" on the screen`);
        return new Point(lines[y].indexOf(text), y);
    };
    const moveTo = ({ x, y }: Point): void => {
        simulateMouse(app, "move", x, y);
        app.render();
    };
    const wait = (ms = DELAY): string | null => {
        vi.advanceTimersByTime(ms);
        return popupLine(app, hover);
    };
    return { app, hover, component, adapter, update, find, moveTo, wait, popup: () => popupLine(app, hover) };
}

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

describe("quick input buttons: the tooltip under the mouse", () => {
    it("[api:QuickInputButton.tooltip] a title, field and inline button shows it after the delay", () => {
        for (const location of [1, 2, 3]) {
            const { update, find, moveTo, wait, component } = setup();
            update({ visible: true, title: "T", buttons: [button(0, "refresh", "Refresh", location)] });
            moveTo(find(REFRESH));
            expect(wait(DELAY - 1)).toBeNull();
            expect(wait(1)).toBe("Refresh");
            expect(component.hasFocus()).toBe(true);
        }
    });

    it("opens above the button, from its first column; below it without room", () => {
        for (const [size, offset] of [
            // Wide, so that the right edge of the screen does not move it.
            [new Size(120, 40), -3],
            [new Size(120, 12), 1],
        ] as const) {
            const { update, find, moveTo, wait, hover } = setup(size);
            update({ visible: true, title: "T", buttons: [button(0, "refresh", "R")] });
            const { x, y } = find(REFRESH);
            for (const column of [x - 1, x + 1]) {
                moveTo(new Point(column, y));
                expect(wait()).toBe("R");
                expect(hover.view.globalPosition).toEqual(new Point(x - 1, y + offset));
                moveTo(new Point(0, y));
            }
        }
    });

    it("[api:QuickInputButtons.Back] Back says so, a cell beside it nothing", () => {
        const { update, find, moveTo, wait, hover } = setup();
        update({ visible: true, title: "Step", buttons: [BACK] });
        const at = find("←");
        moveTo(at);
        expect(wait()).toBe("Back");
        expect(hover.view.globalPosition).toEqual(new Point(at.x, at.y - 3));
        moveTo(new Point(at.x + 1, at.y));
        expect(wait()).toBeNull();
    });

    it("a button without a tooltip has none; one drawn as its tooltip has it too", () => {
        const { update, find, moveTo, wait } = setup();
        update({
            visible: true,
            buttons: [button(0, "refresh"), button(1, "close", ""), { handle: 2, tooltip: "All" }],
        });
        moveTo(find(REFRESH));
        expect(wait()).toBeNull();
        moveTo(find(CLOSE));
        expect(wait()).toBeNull();
        moveTo(find("All"));
        expect(wait()).toBe("All");
    });

    it("the OK button has none, as upstream", () => {
        const { update, find, moveTo, wait } = setup();
        update({ visible: true, canSelectMany: true, buttons: [button(0, "refresh", "Refresh", 2)] });
        moveTo(find("OK"));
        expect(wait()).toBeNull();
        moveTo(find(REFRESH));
        expect(wait()).toBe("Refresh");
    });

    it("the next button shows its own at once, a cell outside the buttons and the picker closes it", () => {
        const { update, find, moveTo, wait, popup } = setup();
        update({ visible: true, buttons: [button(0, "refresh", "Refresh"), button(1, "close", "Close all")] });
        const refresh = find(REFRESH);
        const close = find(CLOSE);
        moveTo(refresh);
        wait();
        moveTo(close);
        expect(popup()).toBe("Close all");
        // A move inside the button changes nothing, one off it closes the popup.
        moveTo(new Point(close.x - 1, close.y));
        expect(popup()).toBe("Close all");
        moveTo(new Point(refresh.x - 4, refresh.y));
        expect(wait()).toBeNull();
        moveTo(refresh);
        expect(wait()).toBe("Refresh");
        moveTo(new Point(0, 39));
        expect(wait()).toBeNull();
    });

    it("a press closes it until the mouse comes back; a toggle, redrawn, hovers anew on the next move", () => {
        const { app, update, find, moveTo, wait, component } = setup();
        update({
            visible: true,
            buttons: [button(0, "refresh", "Refresh"), { ...button(1, "pin", "Keep"), checked: false }],
        });
        const refresh = find(REFRESH);
        moveTo(refresh);
        wait();
        simulateMouse(app, "press", refresh.x, refresh.y);
        expect(wait()).toBeNull();
        simulateMouse(app, "release", refresh.x, refresh.y);
        moveTo(new Point(refresh.x + 1, refresh.y));
        expect(wait()).toBeNull();
        expect(component.isOpen()).toBe(true);

        const pin = find(PIN);
        moveTo(pin);
        simulateClick(app, pin.x, pin.y);
        expect(wait()).toBeNull();
        moveTo(new Point(pin.x + 1, pin.y));
        expect(wait()).toBe("Keep");
    });

    it("new buttons close it, another change of the picker does not", () => {
        const { update, find, moveTo, wait, popup } = setup();
        update({ visible: true, title: "T", prompt: "P", buttons: [BACK, button(0, "refresh", "Refresh")] });
        moveTo(find(REFRESH));
        wait();
        update({ title: "T", prompt: "P", busy: true, placeholder: "x", enabled: true });
        expect(popup()).toBe("Refresh");
        update({ buttons: [BACK, button(0, "refresh", "Reload")] });
        expect(wait()).toBeNull();
        moveTo(find(REFRESH));
        expect(wait()).toBe("Reload");
    });

    it("a title that moves Back away closes it, as does Back going away", () => {
        for (const change of [{ title: "A longer title" }, { buttons: [] }]) {
            const { update, find, moveTo, wait } = setup();
            update({ visible: true, title: "T", buttons: [BACK] });
            moveTo(find("←"));
            expect(wait()).toBe("Back");
            update(change);
            expect(wait()).toBeNull();
        }
    });

    it("a picker that hides or is disabled takes it away", () => {
        for (const change of [{ visible: false }, { enabled: false }]) {
            const { update, find, moveTo, wait } = setup();
            update({ visible: true, buttons: [button(0, "refresh", "Refresh")] });
            const at = find(REFRESH);
            moveTo(at);
            expect(wait()).toBe("Refresh");
            update(change);
            expect(wait()).toBeNull();
            moveTo(new Point(at.x + 1, at.y));
            expect(wait()).toBeNull();
        }
    });
});

describe("quick pick item buttons: the tooltip under the mouse", () => {
    /** The buttons of a row are where those of the active one are. */
    const at = (h: ReturnType<typeof setup>, glyph: string, label: string): Point =>
        new Point(h.find(glyph).x, h.find(label).y);

    it("[api:QuickPickItem.buttons] each of them, also when the mouse comes straight onto a row that hid them", () => {
        const h = setup();
        h.update({ visible: true }, [removable("a.ts"), removable("b.ts")]);
        const remove = at(h, CLOSE, "b.ts");
        const pin = at(h, PIN, "b.ts");
        const pinFirst = at(h, PIN, "a.ts");
        const label = h.find("a.ts");
        h.moveTo(remove);
        expect(h.wait()).toBe("Remove b.ts");
        expect(h.hover.view.globalPosition.y).toBe(remove.y - 3);
        h.moveTo(pin);
        expect(h.popup()).toBe("Pin b.ts");
        h.moveTo(pinFirst);
        expect(h.popup()).toBe("Pin a.ts");
        h.moveTo(label);
        expect(h.wait()).toBeNull();
    });

    it("the detail's line under a button has none, nor has an item without buttons", () => {
        const h = setup();
        h.update({ visible: true }, [{ ...removable("a.ts"), detail: "second" }, { label: "plain" }]);
        h.moveTo(at(h, CLOSE, "second"));
        expect(h.wait()).toBeNull();
        h.moveTo(at(h, CLOSE, "plain"));
        expect(h.wait()).toBeNull();
    });

    it("items redrawn under the mouse close it; the next move shows that of the item there now", () => {
        const h = setup();
        h.update({ visible: true }, ["a.ts", "b.ts", "c.ts"].map(removable));
        const remove = at(h, CLOSE, "b.ts");
        h.moveTo(remove);
        h.wait();
        h.update({}, ["a.ts", "c.ts"].map(removable));
        expect(h.wait()).toBeNull();
        h.moveTo(new Point(remove.x + 1, remove.y));
        expect(h.wait()).toBe("Remove c.ts");
        h.update({}, []);
        expect(h.popup()).toBeNull();
    });

    it("whatever moves the rows closes it: a prompt, the wheel, another active item", () => {
        const changes: ((h: ReturnType<typeof setup>, mouse: Point) => void)[] = [
            (h) => {
                h.update({ prompt: "Pick one" });
            },
            (h, { x, y }) => {
                simulateMouse(h.app, "scroll-down", x, y);
            },
            (h) => {
                h.update({ activeItems: [19] });
            },
            (h) => {
                h.component.view.stepActive(false);
            },
        ];
        for (const change of changes) {
            const h = setup();
            h.update(
                { visible: true },
                Array.from({ length: 20 }, (_, i) => removable(`${String(i)}.ts`)),
            );
            const remove = at(h, CLOSE, " 0.ts");
            h.moveTo(remove);
            expect(h.wait()).toBe("Remove 0.ts");
            change(h, remove);
            expect(h.wait()).toBeNull();
        }
    });
});
