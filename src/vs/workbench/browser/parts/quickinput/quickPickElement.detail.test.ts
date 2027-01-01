import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import { describe, expect, it } from "vitest";

import { expectScreen, screen } from "../../../../../TestUtils/expectScreen.ts";
import { renderElement } from "../../../../../TestUtils/renderElement.ts";
import { simulateClick, simulateMouse } from "../../../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import type { QuickPickItem } from "../../../common/quickPickItem.ts";

import { QuickPickElement } from "./quickPickElement.ts";

const WIDTH = 30;

function makePicker(items: readonly QuickPickItem[], setup: Partial<QuickPickElement> = {}): QuickPickElement {
    const picker = new QuickPickElement();
    picker.preferredWidth = WIDTH;
    picker.placeholder = "";
    Object.assign(picker, setup);
    picker.items = items;
    return picker;
}

function render(picker: QuickPickElement) {
    return renderElement(picker, WIDTH, picker.getMinIntrinsicHeight(WIDTH), { themeVars: true });
}

function mount(picker: QuickPickElement): TestApp {
    const app = TestApp.createWithContent(picker, new Size(WIDTH, picker.getMinIntrinsicHeight(WIDTH)));
    app.render();
    return app;
}

function key(picker: QuickPickElement, name: string): void {
    picker.dispatchEvent(new TUIKeyboardEvent("keydown", { key: name }));
}

/** The list lines on screen, without the frame and the padding. */
function lines(app: TestApp): string[] {
    app.render();
    const rows = app.backend.screenToString().split("\n");
    return rows.slice(3, -1).map((row) => row.replaceAll("│", "").trim());
}

/** `n` two-line items: `item-0`, `detail-0`, … */
function tall(count: number, from = 0): QuickPickItem[] {
    return Array.from({ length: count }, (_, i) => ({
        label: `item-${String(from + i)}`,
        detail: `detail-${String(from + i)}`,
    }));
}

function short(count: number): QuickPickItem[] {
    return Array.from({ length: count }, (_, i) => ({ label: `item-${String(i)}` }));
}

const MIXED: readonly QuickPickItem[] = [
    { label: "fix: crash", description: "a1b2c3", detail: "John · 2 days ago" },
    { label: "plain" },
    { label: "empty", detail: "" },
];

// Border, query, frame separator, then the list.
const FIRST_LINE_Y = 3;

describe("QuickPickElement — detail", () => {
    it("[api:QuickPickItem.detail] is the second line of its item, next to one-line items", () => {
        expectScreen(
            render(makePicker(MIXED)),
            screen`
                ╭────────────────────────────╮
                │                            │
                ├────────────────────────────┤
                │ fix: crash          a1b2c3 │
                │ John · 2 days ago          │
                │ plain                      │
                │ empty                      │
                ╰────────────────────────────╯
            `,
        );
    });

    it("stands under the label, past the checkbox and the icon", () => {
        const items = [{ icon: "*", label: "label", detail: "detail" }, { label: "other" }];
        expectScreen(
            render(makePicker(items, { canPickMany: true })),
            screen`
                ╭────────────────────────────╮
                │                            │
                ├────────────────────────────┤
                │ [ ] * label                │
                │       detail               │
                │ [ ]   other                │
                ╰────────────────────────────╯
            `,
        );
    });

    it("is cut with an ellipsis at the padding, and its line breaks become spaces", () => {
        const body = "for (x) {\n\tbody of the loop, long\n}";
        const backend = render(makePicker([{ label: "for", detail: body }]));
        expect(backend.getTextAt(new Point(0, 4), WIDTH)).toBe("│ for (x) {  body of the lo… │");
    });

    it("is dimmed, and the selection covers both lines", () => {
        const backend = render(makePicker([...tall(2)]));
        const described = render(makePicker([{ label: "a" }, { label: "b", description: "desc" }]));

        // `desc` ends at the right padding of its row.
        const descriptionFg = described.getFgAt(new Point(WIDTH - 3, 4));
        expect(backend.getFgAt(new Point(2, 6))).toBe(descriptionFg);
        expect(backend.getFgAt(new Point(2, 5))).not.toBe(descriptionFg);

        for (const x of [1, 2, WIDTH - 2]) {
            expect(backend.getBgAt(new Point(x, 4))).toBe(backend.getBgAt(new Point(2, 3)));
            expect(backend.getBgAt(new Point(x, 6))).not.toBe(backend.getBgAt(new Point(2, 3)));
        }
        expect(backend.getFgAt(new Point(2, 4))).toBe(backend.getFgAt(new Point(2, 3)));
    });

    it("the first match of detailQuery is highlighted, whatever its case and the spaces around it", () => {
        const items = [{ label: "work" }, { label: "b", detail: "Feature WORK, work" }];
        const plain = render(makePicker(items));
        const matched = render(makePicker(items, { detailQuery: " work " }));

        const changed = Array.from({ length: WIDTH }, (_, x) => x).filter(
            (x) => plain.getFgAt(new Point(x, 5)) !== matched.getFgAt(new Point(x, 5)),
        );
        expect(changed).toEqual([10, 11, 12, 13]);
        expect(matched.getFgAt(new Point(2, 3))).toBe(plain.getFgAt(new Point(2, 3)));

        const atStart = render(makePicker(items, { detailQuery: "feature" }));
        expect(atStart.getFgAt(new Point(2, 5))).toBe(matched.getFgAt(new Point(10, 5)));

        const missed = render(makePicker(items, { detailQuery: "zzz" }));
        expect(missed.getFgAt(new Point(2, 5))).toBe(plain.getFgAt(new Point(2, 5)));
    });

    it("detailQuery is text, not a pattern", () => {
        const items = [{ label: "a" }, { label: "b", detail: "axb a.b" }];
        const plain = render(makePicker(items));
        const matched = render(makePicker(items, { detailQuery: "a.b" }));
        const changed = [2, 3, 4, 5, 6, 7, 8].filter(
            (x) => plain.getFgAt(new Point(x, 5)) !== matched.getFgAt(new Point(x, 5)),
        );
        expect(changed).toEqual([6, 7, 8]);
    });

    it("the picker stays ten lines tall: five two-line items", () => {
        const picker = makePicker(tall(8));
        expect(picker.getMinIntrinsicHeight(WIDTH)).toBe(14);
        const shown = lines(mount(picker));
        expect(shown).toHaveLength(10);
        expect(shown.at(-1)).toBe("detail-4");
    });

    it("the arrows step by items and show the active one with both lines", () => {
        const picker = makePicker([...short(1), ...tall(6, 1)]);
        const app = mount(picker);
        // The fifth two-line item is cut by the bottom of the list.
        expect(lines(app).at(-1)).toBe("item-5");

        for (let i = 0; i < 5; i++) key(picker, "ArrowDown");
        expect(picker.selectedIndex).toBe(5);
        expect(lines(app)).toEqual(expect.arrayContaining(["item-5", "detail-5"]));
        expect(lines(app)[0]).toBe("item-1");

        for (let i = 0; i < 5; i++) key(picker, "ArrowUp");
        expect(lines(app)[0]).toBe("item-0");
    });

    it("PageDown and PageUp step by the lines in view, so no item is paged over", () => {
        const picker = makePicker([...short(10), ...tall(12, 10)]);
        const app = mount(picker);
        const visited: number[] = [];
        for (const name of ["PageDown", "PageDown", "PageDown", "PageDown", "PageUp", "PageUp", "PageUp", "PageUp"]) {
            key(picker, name);
            app.render();
            visited.push(picker.selectedIndex);
        }
        expect(visited).toEqual([10, 15, 20, 21, 16, 11, 2, 0]);
    });

    it("with no active row PageDown counts from the top edge and PageUp from the bottom one", () => {
        const picker = makePicker(tall(12));
        mount(picker);
        picker.clearActive();
        key(picker, "PageDown");
        expect(picker.selectedIndex).toBe(4);

        picker.setActiveIndex(0);
        picker.clearActive();
        key(picker, "PageUp");
        expect(picker.selectedIndex).toBe(7);
    });

    it("a page in an empty list goes nowhere", () => {
        const picker = makePicker([]);
        key(picker, "PageDown");
        key(picker, "PageUp");
        expect(picker.selectedIndex).toBe(0);
    });

    it("a click on the second line picks the item, hover over it makes it active", () => {
        const picker = makePicker([{ label: "a" }, { label: "b", detail: "second" }, { label: "c" }]);
        const accepted: string[] = [];
        picker.onAccept = (item) => accepted.push(item.label);
        const app = mount(picker);

        simulateMouse(app, "move", 5, FIRST_LINE_Y + 2);
        expect(picker.selectedIndex).toBe(1);
        simulateClick(app, 5, FIRST_LINE_Y + 2);
        simulateClick(app, 5, FIRST_LINE_Y + 3);
        expect(accepted).toEqual(["b", "c"]);
    });

    it("in a multi-select a click on the second line toggles the check", () => {
        const items = tall(2);
        const picker = makePicker(items, { canPickMany: true });
        const app = mount(picker);
        simulateClick(app, 5, FIRST_LINE_Y + 3);
        expect([...picker.checkedItems]).toEqual([items[1]]);
        expect(lines(app)).toEqual(["[ ] item-0", "detail-0", "[✓] item-1", "detail-1"]);
    });

    it("refreshItems keeps the scroll, with an active row and without one", () => {
        const picker = makePicker(tall(12));
        const app = mount(picker);
        for (let i = 0; i < 8; i++) key(picker, "ArrowDown");
        for (let i = 0; i < 2; i++) key(picker, "ArrowUp");
        const before = lines(app);
        expect(before[0]).toBe("item-4");

        picker.refreshItems(tall(13));
        expect(lines(app)).toEqual(before);

        picker.clearActive();
        picker.refreshItems(tall(12));
        expect(lines(app)).toEqual(before);
        expect(picker.selectedIndex).toBe(-1);
    });

    it("refreshItems leaves the list where the wheel put it, with the active row just below or above the view", () => {
        const picker = makePicker(tall(12));
        const app = mount(picker);
        for (let i = 0; i < 5; i++) key(picker, "ArrowDown");
        simulateMouse(app, "scroll-up", 5, FIRST_LINE_Y);
        expect(lines(app)[0]).toBe("item-0");
        picker.refreshItems(tall(12));
        expect(lines(app)[0]).toBe("item-0");

        picker.setActiveIndex(0);
        simulateMouse(app, "scroll-down", 5, FIRST_LINE_Y);
        const before = lines(app);
        expect(before[0]).not.toBe("item-0");
        picker.refreshItems(tall(12));
        expect(lines(app)).toEqual(before);
    });

    it("refreshItems keeps an active row on the first line of the view in view when it moves up", () => {
        // Long enough for the scroll not to be clamped by the end of the list.
        const picker = makePicker(tall(30));
        const app = mount(picker);
        for (let i = 0; i < 11; i++) key(picker, "ArrowDown");
        for (let i = 0; i < 4; i++) key(picker, "ArrowUp");
        expect(lines(app)[0]).toBe("item-7");
        picker.refreshItems(tall(29, 1));
        expect(lines(app)[0]).toBe("item-7");
    });

    it("refreshItems follows the first item when another one comes before it", () => {
        const picker = makePicker(tall(2));
        picker.refreshItems([{ label: "new" }, ...tall(2)]);
        expect(picker.selectedIndex).toBe(1);
    });

    it("refreshItems follows the active item to the first place", () => {
        const picker = makePicker(tall(3));
        picker.setActiveIndex(1);
        picker.refreshItems(tall(2, 1));
        expect(picker.selectedIndex).toBe(0);
    });

    it.each([
        ["label", { label: "other", description: "d" }],
        ["description", { label: "a", description: "other" }],
    ])("refreshItems tells items apart by their %s", (_, neighbour) => {
        const item = { label: "a", description: "d" };
        const picker = makePicker([item, neighbour]);
        picker.refreshItems([neighbour, { ...item }]);
        expect(picker.selectedIndex).toBe(1);
    });

    it("refreshItems tells items apart by their detail", () => {
        const items = ["one", "two", "three"].map((detail) => ({ label: "same", detail }));
        const picker = makePicker(items);
        picker.setActiveIndex(1);
        picker.refreshItems([items[2], items[0], { ...items[1] }]);
        expect(picker.selectedIndex).toBe(2);
    });
});
