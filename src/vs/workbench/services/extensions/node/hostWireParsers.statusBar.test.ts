import { describe, expect, it } from "vitest";

import { parseWireStatusBarItem, parseWireStatusBarItemDispose } from "./hostWireParsers.ts";

describe("parseWireStatusBarItem", () => {
    const valid = { handle: 1, id: "demo", alignment: "left", text: "Demo" };

    it("parses a minimal envelope", () => {
        expect(parseWireStatusBarItem(valid)).toEqual(valid);
    });

    it("parses a full envelope", () => {
        expect(
            parseWireStatusBarItem({
                ...valid,
                alignment: "right",
                priority: 100,
                name: "Status Bar Demo",
                command: "demo.click",
                arguments: [1, "two"],
            }),
        ).toEqual({
            handle: 1,
            id: "demo",
            alignment: "right",
            text: "Demo",
            priority: 100,
            name: "Status Bar Demo",
            command: "demo.click",
            arguments: [1, "two"],
        });
    });

    it("color: a CSS string or a theme color id passes; anything else is no color, the item lives on", () => {
        expect(parseWireStatusBarItem({ ...valid, color: "#f44242" })?.color).toBe("#f44242");
        expect(parseWireStatusBarItem({ ...valid, color: { $themeColor: "errorForeground" } })?.color).toEqual({
            $themeColor: "errorForeground",
        });
        for (const color of [null, 42, {}, { $themeColor: 1 }]) {
            expect(parseWireStatusBarItem({ ...valid, color })).toEqual(valid);
        }
    });

    it("[api:StatusBarItem.backgroundColor] backgroundColor: a theme color id passes; anything else is none, the item lives on", () => {
        expect(
            parseWireStatusBarItem({ ...valid, backgroundColor: { $themeColor: "statusBarItem.errorBackground" } })
                ?.backgroundColor,
        ).toEqual({ $themeColor: "statusBarItem.errorBackground" });
        for (const backgroundColor of [null, "#f44242", {}, { $themeColor: 1 }]) {
            expect(parseWireStatusBarItem({ ...valid, backgroundColor })).toEqual(valid);
        }
    });

    it("tooltip: a string or markdown with a string value passes with its flags", () => {
        expect(parseWireStatusBarItem({ ...valid, tooltip: "tip" })?.tooltip).toBe("tip");
        expect(parseWireStatusBarItem({ ...valid, tooltip: "" })?.tooltip).toBe("");
        expect(
            parseWireStatusBarItem({ ...valid, tooltip: { value: "**x**", isTrusted: true, supportThemeIcons: true } })
                ?.tooltip,
        ).toStrictEqual({ value: "**x**", isTrusted: true, supportThemeIcons: true });
        expect(
            parseWireStatusBarItem({
                ...valid,
                tooltip: {
                    value: "x",
                    isTrusted: { enabledCommands: ["a.run", 7, "b.run"] },
                    supportThemeIcons: false,
                },
            })?.tooltip,
        ).toStrictEqual({ value: "x", isTrusted: { enabledCommands: ["a.run", "b.run"] }, supportThemeIcons: false });
    });

    it("tooltip: flags of a foreign type are dropped, the markdown stays", () => {
        expect(
            parseWireStatusBarItem({
                ...valid,
                tooltip: { value: "x", isTrusted: "yes", supportThemeIcons: 1 },
            })?.tooltip,
        ).toStrictEqual({ value: "x" });
        expect(
            parseWireStatusBarItem({ ...valid, tooltip: { value: "x", isTrusted: { enabledCommands: "a.run" } } })
                ?.tooltip,
        ).toStrictEqual({ value: "x" });
        expect(parseWireStatusBarItem({ ...valid, tooltip: { value: "x", isTrusted: null } })?.tooltip).toStrictEqual({
            value: "x",
        });
    });

    it("tooltip: anything else is no tooltip, the item lives on", () => {
        for (const tooltip of [null, 42, true, {}, { value: 42 }, ["x"]]) {
            expect(parseWireStatusBarItem({ ...valid, tooltip })).toStrictEqual(valid);
        }
    });

    it("empty text is a valid item state", () => {
        expect(parseWireStatusBarItem({ ...valid, text: "" })?.text).toBe("");
    });

    it.each([
        ["not an object", "nope"],
        // A function is the only non-object value with fields: without `typeof raw === "object"` it would slip through.
        ["function with the required fields", Object.assign(() => undefined, valid)],
        ["null", null],
        ["no handle", { ...valid, handle: undefined }],
        ["non-numeric handle", { ...valid, handle: "1" }],
        ["infinite handle", { ...valid, handle: Number.POSITIVE_INFINITY }],
        ["no id", { ...valid, id: undefined }],
        ["empty id", { ...valid, id: "" }],
        ["foreign alignment", { ...valid, alignment: "top" }],
        ["no text", { ...valid, text: undefined }],
    ])("rejects the envelope: %s", (_name, raw) => {
        expect(parseWireStatusBarItem(raw)).toBeNull();
    });

    it.each([
        ["non-numeric priority", { priority: "100" }],
        ["NaN priority", { priority: Number.NaN }],
    ])("drops a single field: %s", (_name, patch) => {
        expect(parseWireStatusBarItem({ ...valid, ...patch })?.priority).toBeUndefined();
    });

    it("an empty name is not a name (otherwise the visibility menu would get a nameless entry)", () => {
        expect(parseWireStatusBarItem({ ...valid, name: "" })?.name).toBeUndefined();
    });

    it("an empty command is not a command", () => {
        expect(parseWireStatusBarItem({ ...valid, command: "" })?.command).toBeUndefined();
    });

    it("non-string name and command are dropped", () => {
        const parsed = parseWireStatusBarItem({ ...valid, name: 7, command: 7 });

        expect(parsed?.name).toBeUndefined();
        expect(parsed?.command).toBeUndefined();
    });

    it("a non-array in arguments is dropped", () => {
        expect(parseWireStatusBarItem({ ...valid, command: "c", arguments: "x" })?.arguments).toBeUndefined();
    });
});

describe("parseWireStatusBarItemDispose", () => {
    it("parses the handle", () => {
        expect(parseWireStatusBarItemDispose({ handle: 3 })).toEqual({ handle: 3 });
    });

    it.each([
        ["not an object", 3],
        ["function with the required fields", Object.assign(() => undefined, { handle: 3 })],
        ["null", null],
        ["non-numeric handle", { handle: "3" }],
    ])("rejects the envelope: %s", (_name, raw) => {
        expect(parseWireStatusBarItemDispose(raw)).toBeNull();
    });
});
