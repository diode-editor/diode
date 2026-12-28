import type { StyleColor } from "@tuidom/core/dom/styles/tuiStyle";

import type { IProductIconService } from "../../../../platform/theme/common/productIconService.ts";

import type { IEditorPane } from "./iEditorPane.ts";

/** An editor's icon wherever it is listed: its own one, else the file icon; `undefined` — the column and its gap disappear. */
export function editorPaneIcon(
    pane: IEditorPane,
    icons: IProductIconService,
): { readonly icon: string; readonly color?: StyleColor } | undefined {
    // By the resource's own name: a formatted `a.ts (1a2b3c4)` is still a TypeScript file.
    if (pane.icon === undefined) return icons.fileIcon(pane.label);
    return { icon: icons.glyph(pane.icon.glyph), color: pane.icon.color };
}
