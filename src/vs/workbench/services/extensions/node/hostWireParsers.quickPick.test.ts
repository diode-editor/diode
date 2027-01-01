import { describe, expect, it } from "vitest";

import { parseWireQuickPickDispose, parseWireQuickPickUpdate } from "./hostWireParsers.ts";

describe("parseWireQuickPickUpdate", () => {
    it("carries the input box fields; garbage reads as untouched", () => {
        expect(
            parseWireQuickPickUpdate({
                handle: 3,
                inputBox: true,
                password: true,
                valueSelection: [1, 2],
                validationMessage: { message: "Bad", severity: "warning" },
            }),
        ).toEqual({
            handle: 3,
            inputBox: true,
            password: true,
            valueSelection: [1, 2],
            validationMessage: { message: "Bad", severity: "warning" },
        });
        expect(parseWireQuickPickUpdate({ handle: 3, valueSelection: null, validationMessage: null })).toEqual({
            handle: 3,
            valueSelection: null,
            validationMessage: null,
        });
        for (const valueSelection of [[1], [1, 2, 3], ["a", 2], [1, "b"], "x"]) {
            expect(parseWireQuickPickUpdate({ handle: 3, valueSelection, inputBox: "y", buttons: 1 })).toEqual({
                handle: 3,
            });
        }
    });

    it("[api:QuickPick.buttons] a button needs a handle; a field of another type is dropped alone", () => {
        const full = { handle: 1, icon: "refresh", tooltip: "Refresh", location: 3, checked: false };
        const parsed = parseWireQuickPickUpdate({
            handle: 3,
            buttons: [
                { handle: -1, icon: "arrow-left" },
                full,
                { handle: 2, icon: 5, tooltip: 5, location: "x", checked: "yes" },
                null,
                { handle: "4" },
            ],
        });
        expect(parsed?.buttons).toEqual([{ handle: -1, icon: "arrow-left" }, full, { handle: 2 }]);
        expect(parseWireQuickPickUpdate({ handle: 3, buttons: [] })?.buttons).toEqual([]);
    });

    it("[api:QuickPickItem.buttons] an item's buttons are read as the input's own; anything but a list is no buttons", () => {
        const button = { handle: 0, icon: "close", tooltip: "Remove", checked: true };
        const parsed = parseWireQuickPickUpdate({
            handle: 3,
            items: [
                { handle: 0, label: "a", buttons: [button, null, { icon: "no handle" }] },
                { handle: 1, label: "b", buttons: "x" },
            ],
        });
        expect(parsed?.items?.[0].buttons).toEqual([button]);
        expect(parsed?.items?.[1]).not.toHaveProperty("buttons");
    });

    it("the diff has only the sent fields; null means reset", () => {
        expect(parseWireQuickPickUpdate({ handle: 3, title: null, canSelectMany: true, value: "" })).toEqual({
            handle: 3,
            title: null,
            canSelectMany: true,
            value: "",
        });
    });

    it("all fields come through intact", () => {
        const full = {
            handle: 3,
            visible: false,
            title: "T",
            step: 1,
            totalSteps: 2,
            placeholder: "p",
            prompt: "pr",
            value: "v",
            canSelectMany: true,
            matchOnDescription: false,
            matchOnDetail: true,
            keepScrollPosition: true,
            ignoreFocusOut: false,
            enabled: false,
            busy: true,
            items: [{ handle: 4, label: "L", description: "D", detail: "De", alwaysShow: true }],
            activeItems: [0, 4],
            selectedItems: [],
        };
        expect(parseWireQuickPickUpdate(full)).toEqual(full);
    });

    it("a field of the wrong type means untouched, not a rejection of the whole diff", () => {
        expect(
            parseWireQuickPickUpdate({
                handle: 3,
                title: 5,
                step: "two",
                visible: "yes",
                value: null,
                activeItems: "no",
                selectedItems: [1, -1, 1.5],
                items: "no",
            }),
        ).toEqual({ handle: 3, selectedItems: [1] });
        expect(parseWireQuickPickUpdate({ handle: 3, step: null, totalSteps: Number.NaN })).toEqual({
            handle: 3,
            step: null,
        });
    });

    it("an item without handle is dropped, one without a label stays with an empty one", () => {
        expect(
            parseWireQuickPickUpdate({
                handle: 3,
                items: [null, 5, { label: "no handle" }, { handle: 1.5, label: "fractional" }, { handle: 2, label: 7 }],
            }),
        ).toEqual({
            handle: 3,
            items: [{ handle: 2, label: "", description: undefined, detail: undefined, alwaysShow: false }],
        });
    });

    it("[api:QuickPickItem.iconPath] an item's icon needs an id, a field of another type is dropped alone", () => {
        const icon = { id: "tag", color: "charts.red" };
        const parsed = parseWireQuickPickUpdate({
            handle: 3,
            items: [
                { handle: 0, label: "a", icon, resourceUri: "file:///a" },
                { handle: 1, label: "b", icon: { id: 5 }, resourceUri: 5 },
            ],
        });
        expect(parsed?.items).toEqual([
            { handle: 0, label: "a", alwaysShow: false, icon, resourceUri: "file:///a" },
            { handle: 1, label: "b", alwaysShow: false },
        ]);
    });

    it("an item's separator label is taken only as a string", () => {
        const parsed = parseWireQuickPickUpdate({
            handle: 3,
            items: [
                { handle: 0, label: "a", separatorLabel: "" },
                { handle: 1, label: "b", separatorLabel: null },
            ],
        });
        expect(parsed?.items?.map((item) => item.separatorLabel)).toEqual(["", undefined]);
        expect(parsed?.items?.[1]).not.toHaveProperty("separatorLabel");
    });

    it("no handle or not an object → null", () => {
        expect(parseWireQuickPickUpdate(null)).toBeNull();
        expect(parseWireQuickPickUpdate("x")).toBeNull();
        expect(parseWireQuickPickUpdate({ title: "T" })).toBeNull();
    });
});

describe("parseWireQuickPickDispose", () => {
    it("handle or null", () => {
        expect(parseWireQuickPickDispose({ handle: 3 })).toBe(3);
        expect(parseWireQuickPickDispose({})).toBeNull();
        expect(parseWireQuickPickDispose(null)).toBeNull();
    });
});
