import { INHERITED_BG } from "@tuidom/core/dom/styles/tuiStyle";
import { RenderContext, TUIElement } from "@tuidom/core/dom/tuiElement";
import type { InputElement } from "@tuidom/elements/inputbox/inputElement";
import { HFlexElement, hflexFill, hflexFixed } from "@tuidom/elements/layout/hFlexElement";
import { VStackElement } from "@tuidom/elements/layout/vStackElement";

import { FIELD_ICON_WIDTH, type FieldIconElement } from "./fieldIconElement.ts";

/**
 * A one-row rule under a field. The fields have no background or frame (as in ttt): the line
 * is the only thing that marks where a field is.
 */
export class UnderlineElement extends TUIElement {
    public constructor() {
        super();
        this.style = { fg: "panel.border" };
    }

    public override render(context: RenderContext): void {
        const { fg, bg } = this.resolvedStyle;
        context.drawText(0, 0, "─".repeat(this.layoutSize.width), { fg, bg });
    }
}

/** Rows of {@link underlinedField}: the field and its line. */
export const UNDERLINED_FIELD_HEIGHT = 2;

/**
 * The Search look of a single field: the icon, the field without a background of its own, a line under
 * both. Deviation: upstream's inputs have `input.background` and a border, ours read in any theme.
 */
export function underlinedField(icon: FieldIconElement, input: InputElement): TUIElement {
    input.style = { ...input.style, bg: INHERITED_BG };
    const row = new HFlexElement();
    row.addChild(icon, { width: hflexFixed(FIELD_ICON_WIDTH), height: 1 });
    row.addChild(input, { width: hflexFill(), height: 1 });
    const stack = new VStackElement();
    stack.addChild(row, { width: "fill", height: 1 });
    stack.addChild(new UnderlineElement(), { width: "fill", height: 1 });
    return stack;
}
