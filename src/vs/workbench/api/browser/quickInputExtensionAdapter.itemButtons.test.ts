import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it } from "vitest";

import { simulateClick, simulateMouse } from "../../../../TestUtils/simulateClick.ts";
import { liveThemeVars, TestApp } from "../../../../TestUtils/TestApp.ts";
import { StaticProductIconService } from "../../../platform/theme/common/productIconService.ts";
import { QuickInputComponent } from "../../browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputService } from "../../browser/parts/quickinput/quickInputService.ts";
import type { IWireQuickPickEvent, IWireQuickPickSessionItem, IWireQuickPickUpdate } from "../common/wireTypes.ts";

import { QuickInputExtensionAdapter } from "./quickInputExtensionAdapter.ts";

type WireItem = Omit<IWireQuickPickSessionItem, "handle">;

/** Buttons are named by tooltips: a text is readable in a frame, a glyph is not. */
function buttons(...tooltips: string[]): WireItem["buttons"] {
    return tooltips.map((tooltip, handle) => ({ handle, tooltip }));
}

function setup() {
    const component = new QuickInputComponent();
    const service = new QuickInputService(component);
    const body = new BodyElement();
    const testApp = TestApp.create(body, new Size(44, 16));
    component.attachHost(body);
    const icons = new StaticProductIconService(false);
    const adapter = new QuickInputExtensionAdapter(service, icons);
    const events: IWireQuickPickEvent[] = [];
    const update = (
        changes: Omit<IWireQuickPickUpdate, "handle" | "items">,
        items?: readonly WireItem[],
        handles: readonly number[] = [...(items ?? []).keys()],
    ): void => {
        const wire = items?.map((item, index) => ({ handle: handles[index], ...item }));
        adapter.updateQuickPick({ handle: 5, ...changes, ...(wire === undefined ? {} : { items: wire }) }, (event) =>
            events.push(event),
        );
    };
    const frame = (): string[] => {
        testApp.render();
        return testApp.backend.screenToString().split("\n");
    };
    /** The list lines, between the frame's separator and its bottom. */
    const rows = (): string[] => {
        const lines = frame().map((line) => line.trim());
        const top = lines.findIndex((line) => line.startsWith("├"));
        const bottom = lines.findIndex((line) => line.startsWith("╰"));
        return lines.slice(top + 1, bottom).map((line) => line.replaceAll("│", ""));
    };
    const find = (label: string): Point => {
        const lines = frame();
        const y = lines.findIndex((line) => line.includes(label));
        if (y < 0) throw new Error(`no "${label}" on screen`);
        return new Point(lines[y].indexOf(label), y);
    };
    const click = (label: string): void => {
        const at = find(label);
        simulateClick(testApp, at.x, at.y);
    };
    const hover = (label: string): void => {
        const at = find(label);
        simulateMouse(testApp, "move", at.x, at.y);
    };
    const active = (): string => component.view.items[component.view.selectedIndex]?.label ?? "none";
    return { component, service, testApp, icons, events, update, rows, find, click, hover, active };
}

const THREE: readonly WireItem[] = ["a.ts", "b.ts", "c.ts"].map((label) => ({ label, buttons: buttons("Del") }));

describe("quick pick item buttons: layout", () => {
    it("[api:QuickPickItem.buttons] at the right edge of the active row, in array order; the other rows show none", () => {
        const { update, rows, testApp } = setup();
        update({ visible: true }, [
            { label: "a.ts", description: "src", buttons: buttons("Pin", "Del") },
            { label: "b.ts", description: "src", buttons: buttons("Open") },
            { label: "plain", description: "lib" },
        ]);
        expect(rows()).toEqual([
            " a.ts                   src  Pin  Del ",
            " b.ts                             src ",
            " plain                            lib ",
        ]);
        testApp.sendKey("ArrowDown");
        expect(rows()[0]).toBe(" a.ts                             src ");
        expect(rows()[1]).toBe(" b.ts                       src  Open ");
    });

    it("a row under the mouse shows its buttons too, after the keyboard has moved the active one away", () => {
        const { update, rows, hover, testApp } = setup();
        update({ visible: true }, THREE);
        hover("c.ts");
        testApp.sendKey("ArrowUp");
        expect(rows().map((row) => row.includes("Del"))).toEqual([false, true, true]);
    });

    it("an item with a detail has them on its first line", () => {
        const { update, rows } = setup();
        update({ visible: true }, [{ label: "a.ts", detail: "second line", buttons: buttons("Del") }]);
        expect(rows()).toEqual([" a.ts                             Del ", " second line                          "]);
    });

    it("an icon is its glyph, a button with nothing to show is left out", () => {
        const { update, rows, icons } = setup();
        const list = [{ handle: 0, icon: "close", tooltip: "Remove" }, { handle: 1 }, { handle: 2, tooltip: "Txt" }];
        update({ visible: true }, [{ label: "a.ts", buttons: list }]);
        expect(rows()[0]).toMatch(/^ a\.ts +\S {2}Txt $/u);
        expect(rows()[0]).toContain(` ${icons.codicon("close")}  Txt `);
    });

    it("a long label is cut before the buttons, not covered", () => {
        const { update, rows } = setup();
        update({ visible: true }, [{ label: "x".repeat(60), buttons: buttons("Del") }]);
        expect(rows()[0]).toBe(` ${"x".repeat(30)}…  Del `);
    });

    it("the label takes its room from the group label, which the buttons stand in for", () => {
        const { update, rows, testApp } = setup();
        const label = "x".repeat(28);
        update({ visible: true }, [{ label, separatorLabel: "Group", buttons: buttons("Del") }, { label: "other" }]);
        expect(rows()[0]).toBe(` ${label}     Del `);
        testApp.sendKey("ArrowDown");
        expect(rows()[0]).toBe(` ${label}   Group `);
    });

    it("the last column for the group label: one letter more and it gives way", () => {
        const { update, rows } = setup();
        // 38 columns: two paddings, "  Group", " Del ".
        const fits = "x".repeat(24);
        update({ visible: true }, [{ label: fits, separatorLabel: "Group", buttons: buttons("Del") }]);
        expect(rows()[0]).toBe(` ${fits}  Group  Del `);
        update({}, [{ label: `${fits}x`, separatorLabel: "Group", buttons: buttons("Del") }]);
        expect(rows()[0]).not.toContain("Group");
    });

    it("the line keeps twelve columns: a wider button is left out whole", () => {
        const { update, rows, testApp } = setup();
        update({ visible: true }, [{ label: "label", buttons: buttons("n".repeat(24)) }]);
        expect(rows()[0]).toBe(` label       ${"n".repeat(24)} `);
        update({}, [{ label: "label", buttons: buttons("n".repeat(25)) }]);
        expect(rows()[0].trim()).toBe("label");
        // Nothing stands in for the group label then.
        const label = "x".repeat(35);
        update({}, [{ label, separatorLabel: "Group", buttons: buttons("n".repeat(25)) }, { label: "other" }]);
        const active = rows()[0];
        testApp.sendKey("ArrowDown");
        expect(active).toContain("Group");
        expect(rows()[0]).toBe(active);
    });

    it("on the active row they take its text color", () => {
        const { update, find, testApp } = setup();
        update({ visible: true }, THREE);
        expect(testApp.backend.getFgAt(find("Del"))).toBe(liveThemeVars()["list.activeSelectionForeground"]);
    });
});

describe("quick pick item buttons: clicks", () => {
    it("[api:QuickPick.onDidTriggerItemButton] a click reports the item and the button; nothing is accepted or moved", () => {
        const { update, click, hover, events, component, active } = setup();
        update({ visible: true }, [THREE[0], { label: "b.ts", buttons: buttons("Pin", "Del") }], [3, 7]);
        hover("b.ts");
        events.length = 0;
        click("Del");
        click("Pin");
        expect(events).toEqual([
            { handle: 5, kind: "triggerItemButton", item: 7, button: 1, checked: undefined },
            { handle: 5, kind: "triggerItemButton", item: 7, button: 0, checked: undefined },
        ]);
        expect(component.isOpen()).toBe(true);
        expect(active()).toBe("b.ts");
    });

    it("a click on a button of the row under the mouse leaves another row active", () => {
        const { update, hover, find, testApp, events, active } = setup();
        update({ visible: true }, THREE);
        hover("c.ts");
        testApp.sendKey("ArrowUp");
        const { x } = find("Del");
        simulateClick(testApp, x, find("c.ts").y);
        expect(events.at(-1)).toMatchObject({ kind: "triggerItemButton", item: 2 });
        expect(active()).toBe("b.ts");
    });

    it("a click beside the buttons, on the detail or where a row hides its buttons accepts the item", () => {
        for (const target of ["a.ts", "second"]) {
            const { update, click, events } = setup();
            update({ visible: true }, [{ label: "a.ts", detail: "second", buttons: buttons("Del") }]);
            click(target);
            expect(events.map((event) => event.kind).slice(-2)).toEqual(["changeSelection", "accept"]);
        }
        const { update, find, testApp, events } = setup();
        update({ visible: true }, THREE);
        simulateClick(testApp, find("Del").x, find("b.ts").y);
        expect(events.at(-1)).toMatchObject({ kind: "accept" });
    });

    it("[api:QuickInput.enabled] a disabled picker dims them and ignores the click", () => {
        const { update, click, find, testApp, events } = setup();
        update({ visible: true }, THREE);
        update({ enabled: false });
        events.length = 0;
        expect(testApp.backend.getFgAt(find("Del"))).toBe(liveThemeVars().disabledForeground);
        click("Del");
        expect(events).toEqual([]);
    });

    it("the right button does nothing", () => {
        const { update, find, testApp, events } = setup();
        update({ visible: true }, THREE);
        events.length = 0;
        const at = find("Del");
        simulateClick(testApp, at.x, at.y, "right");
        expect(events).toEqual([]);
    });

    it("in a multi-select the check stays as it was", () => {
        const { update, hover, click, rows, events } = setup();
        update({ visible: true, canSelectMany: true }, THREE);
        expect(rows().join()).not.toContain("Del");
        hover("b.ts");
        events.length = 0;
        click("Del");
        expect(events.map((event) => event.kind)).toEqual(["triggerItemButton"]);
        expect(rows().join()).not.toContain("✓");
    });

    it("[api:QuickInputButton.toggle] a click switches the look, which outlives a filter and the next row", () => {
        const { update, click, find, testApp, events } = setup();
        const pair = [
            { handle: 0, tooltip: "Case", checked: false },
            { handle: 1, tooltip: "Plain" },
        ];
        update({ visible: true }, [{ label: "a.ts", buttons: pair }, { label: "b.ts" }]);
        const color = (label: string): number => testApp.backend.getBgAt(find(label));
        const off = color("Case");
        expect(color("Plain")).toBe(off);
        click("Case");
        const on = color("Case");
        expect(on).not.toBe(off);
        expect(color("Plain")).toBe(off);
        expect(events.at(-1)).toMatchObject({ button: 0, checked: true });

        testApp.sendKey("a");
        expect(color("Case")).toBe(on);
        click("Plain");
        click("Case");
        expect(color("Case")).toBe(off);
        expect(events.slice(-2)).toMatchObject([
            { button: 1, checked: undefined },
            { button: 0, checked: false },
        ]);
    });
});

describe("quick pick item buttons: new items of an open picker", () => {
    it("removing the clicked item puts the next one under the mouse, its button ready", () => {
        const { update, hover, click, rows, active, events } = setup();
        update({ visible: true }, THREE);
        hover("b.ts");
        click("Del");
        update({}, [THREE[0], THREE[2]], [0, 1]);
        expect(rows()).toHaveLength(2);
        expect(active()).toBe("c.ts");
        click("Del");
        expect(events.at(-1)).toMatchObject({ kind: "triggerItemButton", item: 1 });
        // The last row: the one before it is left.
        update({}, [THREE[0]]);
        expect(active()).toBe("a.ts");
        expect(rows()[0]).toContain("Del");
    });

    it("new buttons keep the active item, wherever it has moved", () => {
        const { update, testApp, rows, active } = setup();
        update({ visible: true }, THREE);
        testApp.sendKey("ArrowDown");
        testApp.sendKey("ArrowDown");
        update({}, [THREE[0], { label: "c.ts", buttons: buttons("Unpin") }, THREE[1]]);
        expect(active()).toBe("c.ts");
        expect(rows()[1]).toContain("Unpin");
    });

    it("another list, a new query and a list without buttons start at the top, as upstream", () => {
        const other = [{ label: "x.ts" }, { label: "y.ts" }, { label: "z.ts" }];
        const plain = THREE.map(({ label }) => ({ label }));
        const cases: [readonly WireItem[], readonly WireItem[], string][] = [
            [THREE, other, "x.ts"],
            [plain, plain, "a.ts"],
        ];
        // Only an item far from the active one is left.
        const far = setup();
        far.update({ visible: true }, THREE);
        far.testApp.sendKey("ArrowDown");
        far.testApp.sendKey("ArrowDown");
        far.update({}, [other[0], other[1], THREE[0]]);
        expect(far.active()).toBe("x.ts");

        for (const [before, after, expected] of cases) {
            const { update, testApp, active } = setup();
            update({ visible: true }, before);
            testApp.sendKey("ArrowDown");
            update({}, after);
            expect(active()).toBe(expected);
        }

        const { update, testApp, active } = setup();
        update({ visible: true }, THREE);
        testApp.sendKey("s");
        testApp.sendKey("ArrowDown");
        update({}, THREE);
        expect(active()).toBe("a.ts");
        // These items came under the query on screen.
        testApp.sendKey("ArrowDown");
        update({}, THREE);
        expect(active()).toBe("b.ts");
    });

    it("one item with buttons is enough to keep the row", () => {
        const { update, testApp, active } = setup();
        const mixed = [THREE[0], { label: "plain" }];
        update({ visible: true }, mixed);
        testApp.sendKey("ArrowDown");
        update({}, mixed);
        expect(active()).toBe("plain");
    });

    it("removing the last item makes the one before it active", () => {
        const { update, testApp, active } = setup();
        update({ visible: true }, THREE);
        testApp.sendKey("ArrowDown");
        testApp.sendKey("ArrowDown");
        update({}, THREE.slice(0, 2));
        expect(active()).toBe("b.ts");
    });

    it("the first item stays active when it moves down, all its neighbours gone", () => {
        const { update, active } = setup();
        update({ visible: true }, THREE);
        update({}, [{ label: "x.ts" }, THREE[0]]);
        expect(active()).toBe("a.ts");
    });

    it("other changes do not count as new items", () => {
        const { update, testApp, active } = setup();
        update({ visible: true }, THREE);
        testApp.sendKey("ArrowDown");
        update({ matchOnDescription: true });
        expect(active()).toBe("a.ts");

        testApp.sendKey("s");
        testApp.sendKey("ArrowDown");
        update({ title: "Recent" });
        update({}, THREE);
        expect(active()).toBe("a.ts");
    });

    it("a cleared active row does not count as the last item", () => {
        const { update, active } = setup();
        update({ visible: true }, THREE);
        update({ activeItems: [] });
        expect(active()).toBe("none");
        update({}, THREE);
        expect(active()).toBe("a.ts");
    });
});

describe("item buttons of the editor's own pickers", () => {
    const own = [{ label: "a.ts", buttons: [{ id: 4, label: "Del" }] }, { label: "b.ts" }];

    it("quickPick and quickPickMany report a click and stay open", () => {
        const { service, component, click, hover } = setup();
        const pressed: unknown[] = [];
        const onDidTriggerItemButton = (event: unknown): unknown => pressed.push(event);
        void service.quickPick({ items: own, onDidTriggerItemButton });
        click("Del");
        void service.quickPickMany({ items: own, onDidTriggerItemButton });
        hover("a.ts");
        click("Del");
        expect(pressed).toEqual([
            { button: own[0].buttons?.[0], item: own[0] },
            { button: own[0].buttons?.[0], item: own[0] },
        ]);
        expect(component.isOpen()).toBe(true);
    });

    it("a session without a listener ignores the click and stays open", () => {
        const { service, component, click } = setup();
        const ignore = (): void => undefined;
        const session = service.createQuickPick({
            onDidChangeValue: ignore,
            onDidAccept: ignore,
            onDidChangeActive: ignore,
            onDidChangeSelection: ignore,
            onDidHide: ignore,
        });
        session.update({ items: own });
        session.show();
        expect(() => {
            click("Del");
        }).not.toThrow();
        expect(component.isOpen()).toBe(true);
    });

    it("a picker without a listener ignores the click, the previous show's listener is gone", () => {
        const { service, component, click } = setup();
        const pressed: unknown[] = [];
        void service.quickPick({ items: own, onDidTriggerItemButton: (event) => pressed.push(event) });
        void service.quickPick({ items: own });
        click("Del");
        expect(pressed).toEqual([]);
        const ignore = (): void => undefined;
        const session = service.createQuickPick({
            onDidChangeValue: ignore,
            onDidAccept: ignore,
            onDidChangeActive: ignore,
            onDidChangeSelection: ignore,
            onDidHide: ignore,
            onDidTriggerItemButton: ({ item }) => pressed.push(item.label),
        });
        session.update({ items: own });
        session.show();
        click("Del");
        component.view.resetFlavorState();
        click("Del");
        expect(pressed).toEqual(["a.ts"]);
        expect(component.isOpen()).toBe(true);
    });
});
