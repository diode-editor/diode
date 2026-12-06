import { packRgba } from "@tuidom/core/common/colorUtils";

import { parseCssColor } from "../../../base/common/color.ts";

/** The id of a `{ $themeColor }`; a CSS string or garbage off the wire is none. */
export function themeColorIdOf(value: unknown): string | undefined {
    if (typeof value !== "object" || value === null) return undefined;
    const id = (value as { $themeColor?: unknown }).$themeColor;
    return typeof id === "string" ? id : undefined;
}

/**
 * A color an extension passed, as a cell color: a theme color id, or a CSS string packed with its alpha. A string
 * `parseCssColor` can't read is no color, as upstream's `Color.Format.CSS.parse` failing.
 */
export function cellColorOf(value: unknown): string | number | undefined {
    if (typeof value !== "string") return themeColorIdOf(value);
    const rgba = parseCssColor(value);
    return rgba === null ? undefined : packRgba(rgba.r, rgba.g, rgba.b, Math.round(rgba.a * 255));
}
