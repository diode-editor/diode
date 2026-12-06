import { packRgba } from "@tuidom/core/common/colorUtils";
import { describe, expect, it } from "vitest";

import { cellColorOf, themeColorIdOf } from "./serializedColor.ts";

describe("themeColorIdOf", () => {
    it("extracts the id from { $themeColor }", () => {
        expect(themeColorIdOf({ $themeColor: "x" })).toBe("x");
    });
    it("CSS string / undefined → undefined", () => {
        expect(themeColorIdOf("#fff")).toBeUndefined();
        expect(themeColorIdOf(undefined)).toBeUndefined();
    });
    it("non-string $themeColor and null → undefined (not the value as is, no throw)", () => {
        expect(themeColorIdOf({ $themeColor: 5 })).toBeUndefined();
        expect(themeColorIdOf(null)).toBeUndefined();
    });
});

describe("cellColorOf", () => {
    it("a CSS string is packed with its alpha, a theme color stays an id, garbage is no color", () => {
        expect(cellColorOf("#f4424280")).toBe(packRgba(0xf4, 0x42, 0x42, 0x80));
        expect(cellColorOf({ $themeColor: "errorForeground" })).toBe("errorForeground");
        expect(cellColorOf("not a color")).toBeUndefined();
        expect(cellColorOf(42)).toBeUndefined();
    });
});
