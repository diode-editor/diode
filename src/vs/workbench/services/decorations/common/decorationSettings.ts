import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";

import type { IDecoration } from "./decorations.ts";

/** Upstream reads `explorer.decorations` for the explorer and the tree views of extensions alike. */
export const DECORATIONS_SETTING = "explorer.decorations";

/** What a row draws of a decoration: the color is still a theme token. */
export interface IShownDecoration {
    readonly color?: string;
    readonly badge?: string;
}

/** Upstream `ResourceLabel`'s `fileDecorations: { colors, badges }`: the settings turn either part off. */
export function shownDecoration(
    decoration: IDecoration | undefined,
    configuration: Pick<IConfigurationService, "get">,
): IShownDecoration | undefined {
    if (decoration === undefined) return undefined;
    return {
        color: configuration.get("explorer.decorations.colors") ? decoration.color : undefined,
        badge: configuration.get("explorer.decorations.badges") ? decoration.badge : undefined,
    };
}
