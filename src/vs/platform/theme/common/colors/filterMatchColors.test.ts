import { packRgb, packRgba } from "@tuidom/core/common/colorUtils";
import { describe, expect, it } from "vitest";

import { WorkbenchTheme } from "../workbenchTheme.ts";

const theme = (type: "dark" | "light", colors: Record<string, string> = {}): WorkbenchTheme =>
    WorkbenchTheme.fromThemeFile({ name: "t", type, colors });

describe("list filter match colors", () => {
    it.each(["dark", "light"] as const)("%s: upstream's editor match color", (type) => {
        expect(theme(type).getRequiredColor("list.filterMatchBackground")).toBe(packRgba(0xea, 0x5c, 0x00, 0x55));
    });

    it("follows a theme's editor.findMatchHighlightBackground, unless the theme sets its own", () => {
        const editor = { "editor.findMatchHighlightBackground": "#102030" };
        expect(theme("dark", editor).getRequiredColor("list.filterMatchBackground")).toBe(packRgb(0x10, 0x20, 0x30));
        const own = theme("dark", { ...editor, "list.filterMatchBackground": "#405060" });
        expect(own.getRequiredColor("list.filterMatchBackground")).toBe(packRgb(0x40, 0x50, 0x60));
    });

    it("the border has no default: a terminal cell has no border", () => {
        expect(theme("dark").getColor("list.filterMatchBorder")).toBeUndefined();
    });
});
