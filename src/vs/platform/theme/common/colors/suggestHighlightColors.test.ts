import { packRgb } from "@tuidom/core/common/colorUtils";
import { describe, expect, it } from "vitest";

import { WorkbenchTheme } from "../workbenchTheme.ts";

const theme = (type: "dark" | "light", colors: Record<string, string> = {}): WorkbenchTheme =>
    WorkbenchTheme.fromThemeFile({ name: "t", type, colors });

describe("suggest widget match highlight colors", () => {
    it.each(["dark", "light"] as const)(
        "a %s theme without the keys falls back to list.highlightForeground",
        (type) => {
            const t = theme(type, { "list.highlightForeground": "#102030" });
            const expected = packRgb(0x10, 0x20, 0x30);
            expect(t.getRequiredColor("list.focusHighlightForeground")).toBe(expected);
            expect(t.getRequiredColor("editorSuggestWidget.highlightForeground")).toBe(expected);
            expect(t.getRequiredColor("editorSuggestWidget.focusHighlightForeground")).toBe(expected);
        },
    );

    it("the defaults: Diode's list.highlightForeground per theme type", () => {
        expect(theme("dark").getRequiredColor("editorSuggestWidget.highlightForeground")).toBe(
            packRgb(0x64, 0xc8, 0xff),
        );
        expect(theme("light").getRequiredColor("editorSuggestWidget.focusHighlightForeground")).toBe(
            packRgb(0x00, 0x66, 0xbf),
        );
    });

    it("the focused highlight follows list.focusHighlightForeground, the plain one does not", () => {
        const t = theme("dark", { "list.focusHighlightForeground": "#405060" });
        expect(t.getRequiredColor("editorSuggestWidget.focusHighlightForeground")).toBe(packRgb(0x40, 0x50, 0x60));
        expect(t.getRequiredColor("editorSuggestWidget.highlightForeground")).toBe(packRgb(0x64, 0xc8, 0xff));
    });

    it("a theme's own suggest keys win", () => {
        const t = theme("dark", {
            "editorSuggestWidget.highlightForeground": "#010203",
            "editorSuggestWidget.focusHighlightForeground": "#040506",
        });
        expect(t.getRequiredColor("editorSuggestWidget.highlightForeground")).toBe(packRgb(1, 2, 3));
        expect(t.getRequiredColor("editorSuggestWidget.focusHighlightForeground")).toBe(packRgb(4, 5, 6));
    });
});
