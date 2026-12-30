import { knownCodicon } from "../../../base/common/codicons.ts";
import { Uri } from "../../../base/common/uri.ts";
import type { IProductIconService } from "../../../platform/theme/common/productIconService.ts";
import type { IWireThemeIcon } from "../common/treeViewWireTypes.ts";

export interface IRowIcon {
    /** `""` for a name unknown or missing from the Unicode set. */
    readonly glyph: string;
    readonly color?: string | number;
}

/** An unknown color is dropped: its token would throw in the frame. */
export function themeIconGlyph(
    { id, color }: IWireThemeIcon,
    icons: IProductIconService,
    hasColor: (token: string) => boolean,
): IRowIcon {
    const glyph = icons.glyph(knownCodicon(id) ?? "");
    // Stryker disable next-line ConditionalExpression: equivalent — no theme has an `undefined` token, the row is uncolored either way
    return { glyph, color: color !== undefined && hasColor(color) ? color : undefined };
}

/** Upstream `ThemeIcon.isFile`/`isFolder`: with a resource such an icon stands for the resource's own. */
export function isResourceIcon({ id }: IWireThemeIcon): boolean {
    return id === "file" || id === "folder";
}

/** The file icon as in Explorer, where a folder has none. */
export function resourceIconGlyph(resourceUri: string, isFolder: boolean, icons: IProductIconService): IRowIcon | null {
    if (isFolder) return null;
    const path = Uri.parse(resourceUri).path;
    const fileIcon = icons.fileIcon(path.slice(path.lastIndexOf("/") + 1));
    return fileIcon === undefined ? null : { glyph: fileIcon.icon, color: fileIcon.color };
}
