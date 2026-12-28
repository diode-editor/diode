import { CODICON_GLYPHS } from "../../../../base/common/codicons.generated.ts";
import { codicon, type IProductIcon } from "../../../../base/common/codicons.ts";
import { TERMINAL_ANSI_COLOR_KEYS } from "../../../../platform/theme/common/colors/terminalColors.ts";

/** Upstream `TerminalIcon`, only the `ThemeIcon` form: a terminal draws no images. */
export interface ITerminalIcon {
    readonly id: string;
    /** A theme color id. */
    readonly color?: string;
}

/** What an extension gave its terminal; a terminal opened by a person has neither. */
export interface ITerminalAppearance {
    readonly icon?: ITerminalIcon;
    /** A theme color id; colors the icon only. */
    readonly color?: string;
}

/** Upstream `terminal.integrated.tabs.defaultIcon`. */
const DEFAULT_ICON = codicon("terminal");

/** Upstream `getStandardColors`: `terminal.ansi*` without the bright ones, which are the palette's second half. */
const STANDARD_COLORS: readonly string[] = TERMINAL_ANSI_COLOR_KEYS.slice(0, 8);

/** The terminal's own codicon; an unknown one, or one missing from the Unicode set, is the default icon. */
export function terminalIcon({ icon }: ITerminalAppearance): IProductIcon {
    // `hasOwn`: `constructor` is no codicon.
    if (icon === undefined || !Object.hasOwn(CODICON_GLYPHS, icon.id)) return DEFAULT_ICON;
    const { nerdFont, unicode } = codicon(icon.id);
    return { nerdFont, unicode: unicode || DEFAULT_ICON.unicode };
}

/**
 * The theme token the icon is drawn with. Upstream `getColorClass`: the terminal's color wins over the icon's even
 * when it is not one of the standard colors and so draws nothing.
 */
export function terminalIconColor({ icon, color = icon?.color }: ITerminalAppearance): string | undefined {
    return color !== undefined && STANDARD_COLORS.includes(color) ? color : undefined;
}
