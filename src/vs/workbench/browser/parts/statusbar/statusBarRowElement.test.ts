import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";
import { describe, expect, it } from "vitest";

import { renderElement } from "../../../../../TestUtils/renderElement.ts";

import { layoutStatusBarRow, StatusBarRowElement } from "./statusBarRowElement.ts";

describe("layoutStatusBarRow", () => {
    it("items that fit keep their widths", () => {
        expect(layoutStatusBarRow(100, [8, 10], [13, 7])).toEqual({ left: [8, 10], right: [13, 7] });
    });

    it("caps every item at 40% of the bar, on both sides", () => {
        expect(layoutStatusBarRow(200, [120], [90])).toEqual({ left: [80], right: [80] });
        expect(layoutStatusBarRow(80, [32, 33], [])).toEqual({ left: [32, 32], right: [] });
        // 40% of 81 is 32.4: a column is whole.
        expect(layoutStatusBarRow(81, [40], [])).toEqual({ left: [32], right: [] });
    });

    it("fills the bar exactly between the two edge paddings", () => {
        expect(layoutStatusBarRow(10, [4], [4])).toEqual({ left: [4], right: [4] });
        expect(layoutStatusBarRow(10, [4], [3, 2])).toEqual({ left: [4], right: [0, 2] });
    });

    it("the right group loses its leftmost, highest priority, items first", () => {
        // 28 columns for items: 8 on the left leaves 20; from the right 6 + 6 fit, the 10 does not.
        expect(layoutStatusBarRow(30, [8], [10, 6, 6])).toEqual({ left: [8], right: [0, 6, 6] });
    });

    it("a right item that does not fit hides every item left of it, even one that would fit", () => {
        expect(layoutStatusBarRow(30, [8], [2, 10, 12])).toEqual({ left: [8], right: [0, 0, 12] });
    });

    it("the left items never give way to the right ones", () => {
        expect(layoutStatusBarRow(30, [10, 10], [9])).toEqual({ left: [10, 10], right: [0] });
    });

    it("the first left item past the edge is hidden with everything after it, the right group too", () => {
        expect(layoutStatusBarRow(30, [10, 10, 12, 2], [2])).toEqual({ left: [10, 10, 0, 0], right: [0] });
    });

    it("a bar narrower than its paddings shows nothing", () => {
        expect(layoutStatusBarRow(1, [1], [1])).toEqual({ left: [0], right: [0] });
    });
});

describe("StatusBarRowElement", () => {
    function row(left: string[], right: string[]): StatusBarRowElement {
        const element = new StatusBarRowElement();
        element.setItems(
            left.map((text) => new TextLabelElement(text)),
            right.map((text) => new TextLabelElement(text)),
        );
        return element;
    }

    function line(element: StatusBarRowElement, width: number): string {
        return renderElement(element, width, 1).screenToString().split("\n")[0];
    }

    it("left items from the left padding, right items flush with the right padding", () => {
        expect(line(row(["ab", "cd"], ["ef", "gh"]), 12)).toBe(" abcd  efgh ");
    });

    it("a hidden item leaves no trace and no gap", () => {
        expect(line(row(["abcdefgh"], ["1234567", "ef", "gh"]), 20)).toBe(" abcdefgh      efgh ");
    });

    it("lays out again at a new width", () => {
        const element = row(["abcdefgh"], ["1234567", "ef", "gh"]);
        expect(line(element, 24)).toBe(" abcdefgh   1234567efgh ");
        expect(line(element, 20)).toBe(" abcdefgh      efgh ");
    });

    it("its natural width is its items' with the two paddings, its height a single row", () => {
        const element = row(["ab"], ["cde"]);
        expect(element.getMaxIntrinsicWidth(1)).toBe(7);
        expect(element.getMinIntrinsicWidth()).toBe(0);
        expect([element.getMinIntrinsicHeight(), element.getMaxIntrinsicHeight()]).toEqual([1, 1]);
    });

    it("reports its items by side", () => {
        const element = row(["ab"], ["cd", "ef"]);
        expect(element.leftItems().map((item) => (item as TextLabelElement).getText())).toEqual(["ab"]);
        expect(element.rightItems().map((item) => (item as TextLabelElement).getText())).toEqual(["cd", "ef"]);
    });
});
