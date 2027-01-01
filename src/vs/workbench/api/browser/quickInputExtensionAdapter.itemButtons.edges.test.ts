import { Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it } from "vitest";

import { simulateClick, simulateMouse } from "../../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../../TestUtils/TestApp.ts";
import { StaticProductIconService } from "../../../platform/theme/common/productIconService.ts";
import { QuickInputComponent } from "../../browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputService } from "../../browser/parts/quickinput/quickInputService.ts";
import type { IWireQuickPickEvent, IWireQuickPickSessionItem } from "../common/wireTypes.ts";

import { QuickInputExtensionAdapter } from "./quickInputExtensionAdapter.ts";

/**
 * A picker of an extension that removes the item whose "Del" was clicked and sends the list again on "Pin", as the
 * usual `onDidTriggerItemButton` handlers do. The mouse stays where the test has put it.
 */
function openPicker(labels: readonly string[], width = 44) {
    const component = new QuickInputComponent();
    const body = new BodyElement();
    const testApp = TestApp.create(body, new Size(width, 20));
    component.attachHost(body);
    const adapter = new QuickInputExtensionAdapter(
        new QuickInputService(component),
        new StaticProductIconService(false),
    );
    const log: string[] = [];
    let shown = [...labels];
    const wire = (): IWireQuickPickSessionItem[] =>
        shown.map((label, handle) => ({
            handle,
            label,
            buttons: [
                { handle: 0, tooltip: "Pin" },
                { handle: 1, tooltip: "Del" },
            ],
        }));
    const onEvent = (event: IWireQuickPickEvent): void => {
        if (event.kind === "accept") log.push("accept");
        if (event.kind !== "triggerItemButton") return;
        const label = shown[event.item];
        log.push(`${event.button === 1 ? "Del" : "Pin"} ${label}`);
        if (event.button === 1) shown = shown.filter((other) => other !== label);
        adapter.updateQuickPick({ handle: 1, items: wire() }, onEvent);
    };
    adapter.updateQuickPick({ handle: 1, visible: true, items: wire() }, onEvent);

    const lines = (): string[] => {
        testApp.render();
        return testApp.backend.screenToString().split("\n");
    };
    const rowOf = (label: string): number => lines().findIndex((line) => line.includes(` ${label} `));
    /** The column of a button, read from the active row. */
    const columnOf = (button: string): number => Math.max(...lines().map((line) => line.indexOf(button)));
    const hover = (x: number, y: number): void => {
        simulateMouse(testApp, "move", x, y);
    };
    const click = (x: number, y: number): void => {
        simulateClick(testApp, x, y);
        testApp.render();
    };
    const active = (): string => component.view.items[component.view.selectedIndex]?.label ?? "none";
    return { testApp, log, lines, rowOf, columnOf, hover, click, active };
}

describe("quick pick item buttons after a query", () => {
    it("a click on a button whose handler sends the items again keeps the active item", () => {
        const { testApp, rowOf, columnOf, hover, click, active, log } = openPicker(["a1", "a2", "a3", "b"]);
        testApp.sendKey("a");
        const x = columnOf("Pin");
        const y = rowOf("a3");
        hover(x, y);
        click(x, y);
        expect(log).toEqual(["Pin a3"]);
        expect(active()).toBe("a3");
    });

    it("a second click on the same spot removes the next item, it does not accept it", () => {
        const { testApp, rowOf, columnOf, hover, click, log } = openPicker(["a1", "a2", "a3", "a4", "b"]);
        testApp.sendKey("a");
        const x = columnOf("Del");
        const y = rowOf("a2");
        hover(x, y);
        click(x, y);
        click(x, y);
        expect(log).toEqual(["Del a2", "Del a3"]);
    });
});

describe("quick pick item buttons under a mouse that stays still", () => {
    it("the item that took the place of a removed one shows its buttons, a second click removes it", () => {
        const { testApp, rowOf, columnOf, hover, click, lines, log, active } = openPicker(["a", "b", "c", "d"]);
        const x = columnOf("Del");
        const y = rowOf("c");
        hover(x, y);
        testApp.sendKey("ArrowUp");
        testApp.sendKey("ArrowUp");
        expect(active()).toBe("a");
        click(x, y);
        expect(log).toEqual(["Del c"]);
        expect(lines()[y]).toMatch(/ d .*Del/u);
        click(x, y);
        expect(log).toEqual(["Del c", "Del d"]);
    });

    it("the item a filter has put under the mouse shows its buttons", () => {
        const { testApp, rowOf, columnOf, hover, lines } = openPicker(["a1", "b", "a2", "a3"]);
        hover(columnOf("Del"), rowOf("a2"));
        const y = rowOf("a2");
        testApp.sendKey("a");
        expect(lines()[y]).toMatch(/ a3 .*Del/u);
    });

    it("the item the wheel has put under the mouse shows its buttons", () => {
        const labels = Array.from({ length: 30 }, (_, index) => `item${String(index)}`);
        const { testApp, rowOf, columnOf, hover, lines } = openPicker(labels);
        const x = columnOf("Del");
        const y = rowOf("item4");
        hover(x, y);
        simulateMouse(testApp, "scroll-down", x, y);
        expect(lines()[y]).not.toContain("item4 ");
        expect(lines()[y]).toMatch(/item\d+ .*Del/u);
    });
});

describe("quick pick item buttons in a narrow terminal", () => {
    it.each([30, 26, 22, 18])("%i columns: the line keeps twelve columns or shows no button", (width) => {
        const label = "abcdefghijklmnop";
        const { lines } = openPicker([label], width);
        const row = lines().find((line) => line.includes("│ ") && /[a-p]{3}|Del/u.test(line)) ?? "";
        const inside = row.slice(row.indexOf("│") + 1, row.lastIndexOf("│"));
        const firstButton = [inside.indexOf(" Pin "), inside.indexOf(" Del ")].filter((at) => at >= 0);
        const line = Math.min(inside.length, ...firstButton);
        expect(firstButton.length === 0 || line >= 12, `"${inside}"`).toBe(true);
        expect(inside).toContain("abc");
    });
});
