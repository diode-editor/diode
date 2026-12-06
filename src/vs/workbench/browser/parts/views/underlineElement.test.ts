import { Point } from "@tuidom/core/common/geometryPromitives";
import { InputElement } from "@tuidom/elements/inputbox/inputElement";
import { describe, expect, it } from "vitest";

import { renderElement } from "../../../../../TestUtils/renderElement.ts";
import { ConfigurationRegistry } from "../../../../platform/configuration/common/configurationRegistry.ts";
import { InMemoryConfigurationService } from "../../../../platform/configuration/common/inMemoryConfigurationService.ts";
import { computeThemeVars } from "../../../../platform/theme/browser/themeStyleVars.ts";
import {
    NERD_FONT_SETTING,
    ProductIconService,
    StaticProductIconService,
} from "../../../../platform/theme/common/productIconService.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { CONFIGURATION_CONTRIBUTIONS } from "../../../common/configuration/configurationContributions.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";

import { FieldIconElement } from "./fieldIconElement.ts";
import { UNDERLINED_FIELD_HEIGHT, underlinedField } from "./underlineElement.ts";

function field(
    icon: FieldIconElement,
    placeholder: string,
): { input: InputElement; view: ReturnType<typeof underlinedField> } {
    const input = new InputElement();
    input.placeholder = placeholder;
    const view = underlinedField(icon, input);
    view.style = { fg: "sideBar.foreground", bg: "sideBar.background" };
    return { input, view };
}

describe("underlinedField", () => {
    it("draws the icon, the field after a one-column gap, and a line under both", () => {
        const { view } = field(new FieldIconElement(new StaticProductIconService(false), "git-commit"), "Message");
        const rows = renderElement(view, 12, UNDERLINED_FIELD_HEIGHT, { themeVars: true }).screenToString().split("\n");
        expect(rows).toEqual(["● Message   ", "─".repeat(12)]);
    });

    it("the field has no fill of its own, the icon is dim, the line is panel.border", () => {
        const custom = WorkbenchTheme.fromThemeFile({
            ...darkPlusTheme,
            colors: { ...darkPlusTheme.colors, "input.foreground": "#FF0000", "sideBar.foreground": "#00FF00" },
        });
        const { input, view } = field(new FieldIconElement(new StaticProductIconService(false), "search"), "");
        input.inputState.insert("abc");
        const backend = renderElement(view, 12, UNDERLINED_FIELD_HEIGHT, { styleVars: computeThemeVars(custom) });
        expect(backend.getFgAt(new Point(0, 0))).toBe(custom.getRequiredColor("descriptionForeground"));
        expect(backend.getBgAt(new Point(0, 0))).toBe(custom.getRequiredColor("sideBar.background"));
        expect(backend.getFgAt(new Point(2, 0))).toBe(custom.getRequiredColor("input.foreground"));
        expect(backend.getBgAt(new Point(2, 0))).toBe(custom.getRequiredColor("sideBar.background"));
        expect(backend.getFgAt(new Point(0, 1))).toBe(custom.getRequiredColor("panel.border"));
        expect(backend.getBgAt(new Point(11, 1))).toBe(custom.getRequiredColor("sideBar.background"));
    });
});

describe("FieldIconElement", () => {
    it("follows the Nerd Font setting live and stops after dispose", async () => {
        const config = new InMemoryConfigurationService(new ConfigurationRegistry(CONFIGURATION_CONTRIBUTIONS));
        await config.updateValue(NERD_FONT_SETTING, "off");
        const icon = new FieldIconElement(new ProductIconService(config, "xterm-256color"), "search");
        const { view } = field(icon, "Find");
        const firstRow = (): string =>
            renderElement(view, 8, UNDERLINED_FIELD_HEIGHT, { themeVars: true }).screenToString().split("\n")[0];
        expect(firstRow()).toBe("⚲ Find  ");

        await config.updateValue(NERD_FONT_SETTING, "on");
        expect(firstRow()).toBe(" Find  ");

        icon.dispose();
        await config.updateValue(NERD_FONT_SETTING, "off");
        expect(firstRow()).toBe(" Find  ");
    });
});
