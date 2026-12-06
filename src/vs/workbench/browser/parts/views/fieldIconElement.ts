import { INHERITED_BG } from "@tuidom/core/dom/styles/tuiStyle";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";

import type { IDisposable } from "../../../../base/common/lifecycle.ts";
import type { IProductIconService } from "../../../../platform/theme/common/productIconService.ts";

/** Columns of the icon in front of an underlined field: the glyph and a gap before the text. */
export const FIELD_ICON_WIDTH = 2;

/**
 * The dimmed codicon in front of an underlined field (Search query, commit message, Extensions search).
 * Follows `diode.icons.nerdFont` on the fly; the owner disposes it with its view.
 */
export class FieldIconElement extends TextLabelElement implements IDisposable {
    private readonly listener: IDisposable;

    public constructor(icons: IProductIconService, name: string) {
        super(icons.codicon(name));
        this.setColors("descriptionForeground", INHERITED_BG);
        this.listener = icons.onDidChange(() => {
            this.setText(icons.codicon(name));
        });
    }

    public dispose(): void {
        this.listener.dispose();
    }
}
