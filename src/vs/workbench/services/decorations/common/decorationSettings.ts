import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import type { IWorkbenchColors } from "../../../../platform/theme/common/colors/colorContributions.ts";
import type { ThemeService } from "../../themes/common/themeService.ts";

import type { IDecoration } from "./decorations.ts";

/** Upstream reads `explorer.decorations` for the explorer, Open Editors and the tree views of extensions alike. */
export const DECORATIONS_SETTING = "explorer.decorations";
/** The editor tabs have settings of their own. */
export const EDITOR_DECORATIONS_SETTING = "workbench.editor.decorations";

export type DecorationsSection = typeof DECORATIONS_SETTING | typeof EDITOR_DECORATIONS_SETTING;

/** What a row draws of a decoration: the color is still a theme token. */
export interface IShownDecoration {
    readonly color?: string;
    readonly badge?: string;
}

/** Upstream `ResourceLabel`'s `fileDecorations: { colors, badges }`: the settings turn either part off. */
export function shownDecoration(
    decoration: IDecoration | undefined,
    configuration: Pick<IConfigurationService, "get">,
    section: DecorationsSection,
): IShownDecoration | undefined {
    if (decoration === undefined) return undefined;
    return {
        color: configuration.get(`${section}.colors`) ? decoration.color : undefined,
        badge: configuration.get(`${section}.badges`) ? decoration.badge : undefined,
    };
}

/** {@link shownDecoration} with the color resolved by the theme; `undefined` for no color or one the theme lacks. */
export function resolvedDecoration(
    decoration: IDecoration | undefined,
    configuration: Pick<IConfigurationService, "get">,
    section: DecorationsSection,
    themeService: ThemeService | null,
): { readonly color?: number; readonly badge?: string } | undefined {
    const shown = shownDecoration(decoration, configuration, section);
    if (shown === undefined) return undefined;
    return { color: themeService?.theme.getColor(shown.color as keyof IWorkbenchColors), badge: shown.badge };
}
