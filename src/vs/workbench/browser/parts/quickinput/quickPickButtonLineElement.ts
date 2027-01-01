import { BoxConstraints, type Point, Size } from "@tuidom/core/common/geometryPromitives";
import { TUIElement } from "@tuidom/core/dom/tuiElement";
import { LIST_ROW_ACTIVE_STATE } from "@tuidom/elements/list/listViewElement";

import type { QuickPickItemButton } from "../../../common/quickPickItem.ts";

import { BUTTON_STYLE, QuickInputButtonBarElement } from "./quickInputButtonBarElement.ts";
import type { IQuickInputButtonSpot } from "./quickInputButtonHover.ts";

/** Buttons never squeeze the label's line below this. */
const MIN_LINE_WIDTH = 12;

const ROW_BUTTON_STYLE = {
    ...BUTTON_STYLE,
    when: [{ states: ["in:selected"], fg: "list.activeSelectionForeground" }, ...BUTTON_STYLE.when],
};

/**
 * The label's line of an item with buttons. They take columns only while the row is active or under the mouse, so the
 * line is built for both widths: texts cannot change during layout.
 */
export class QuickPickButtonLineElement extends TUIElement {
    private readonly bar = new QuickInputButtonBarElement<QuickPickItemButton>(ROW_BUTTON_STYLE);
    private readonly barWidth: number;
    private readonly fullLine: TUIElement;
    private readonly shortLine: TUIElement;

    public constructor(
        private readonly buttons: readonly QuickPickItemButton[],
        width: number,
        buildLine: (width: number) => TUIElement,
    ) {
        super();
        this.bar.setButtons(buttons);
        this.barWidth = this.bar.fittingWidth(width - MIN_LINE_WIDTH);
        this.fullLine = buildLine(width);
        this.shortLine = buildLine(width - this.barWidth);
        for (const child of [this.fullLine, this.shortLine, this.bar]) this.appendChild(child);
    }

    /** At a screen point, also before the row reveals it: the mouse may come onto the row right at a button. */
    public buttonAt(point: Point): IQuickInputButtonSpot | undefined {
        return this.bar.buttonAt(point, this.globalPosition.x + this.layoutSize.width - this.barWidth, this.barWidth);
    }

    /**
     * The button drawn at a screen point, a toggle switched. By geometry: the list hands a click over to its rows in
     * its default action, and the picker has consumed the click by then.
     */
    public press(point: Point): QuickPickItemButton | undefined {
        const button = this.bar.buttonOf(this.bar.elementFromPoint(point));
        if (button?.checked !== undefined) {
            button.checked = !button.checked;
            this.bar.setButtons(this.buttons);
        }
        return button;
    }

    protected override performLayout(constraints: BoxConstraints): Size {
        const size = super.performLayout(constraints);
        // The list itself never has the focus, so its own state covers only the row under the mouse.
        const revealed = this.hasStyleStateWithin("selected") || this.hasStyleStateWithin(LIST_ROW_ACTIVE_STATE);
        const barWidth = revealed ? this.barWidth : 0;
        const lineWidth = size.width - barWidth;
        const place = (child: TUIElement, x: number, width: number): void => {
            this.layoutChild(child, x, 0, BoxConstraints.tight(new Size(width, size.height)));
        };
        // The short line is opaque and lies over the full one.
        place(this.fullLine, 0, lineWidth);
        place(this.shortLine, 0, revealed ? lineWidth : 0);
        place(this.bar, lineWidth, barWidth);
        return size;
    }
}
