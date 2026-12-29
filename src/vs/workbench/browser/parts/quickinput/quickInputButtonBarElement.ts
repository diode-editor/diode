import { BoxConstraints, Size } from "@tuidom/core/common/geometryPromitives";
import { TUIElement } from "@tuidom/core/dom/tuiElement";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";

import { TOGGLE_STYLE } from "../toggleStyle.ts";

/** Upstream `IQuickInputButton`; Back is not one of them, it has its own flag, key and command. */
export interface QuickInputButton {
    /** Unique among the buttons of one input. */
    readonly id: number;
    /** A glyph, or a text for an icon a terminal cannot draw. */
    readonly label: string;
    readonly location: "title" | "inline" | "input";
    /** Set only for a toggle. */
    readonly checked?: boolean;
}

/** A row of buttons. One that does not fit is left out whole: a cut label would be a button of unknown meaning. */
export class QuickInputButtonBarElement extends TUIElement {
    public onTrigger: ((button: QuickInputButton) => void) | null = null;

    private buttons: readonly QuickInputButton[] = [];
    private readonly labels: TextLabelElement[] = [];

    /** Labels are reused by position: an update between a press and its release must not lose the click. */
    public setButtons(buttons: readonly QuickInputButton[]): void {
        this.buttons = buttons;
        for (const label of this.labels.splice(buttons.length)) this.removeChild(label);
        for (const [index, button] of buttons.entries()) {
            const label = this.labels.at(index) ?? this.addLabel(index);
            label.setText(` ${button.label} `);
            label.setStyleState("checked", button.checked === true);
        }
    }

    /** Columns taken by the buttons that fit into `available`. */
    public fittingWidth(available: number): number {
        return this.fittingWidths(available).reduce((sum, width) => sum + width, 0);
    }

    protected override performLayout(constraints: BoxConstraints): Size {
        const size = super.performLayout(constraints);
        let x = 0;
        for (const [index, width] of this.fittingWidths(size.width).entries()) {
            this.layoutChild(this.labels[index], x, 0, BoxConstraints.tight(new Size(width, 1)));
            x += width;
        }
        return size;
    }

    /** Zero for a button that does not fit. */
    private fittingWidths(available: number): number[] {
        let left = available;
        return this.labels.map((label) => {
            const width = label.getMaxIntrinsicWidth(1);
            if (width > left) return 0;
            left -= width;
            return width;
        });
    }

    private addLabel(index: number): TextLabelElement {
        const label = new TextLabelElement("");
        label.style = TOGGLE_STYLE;
        label.addEventListener("click", (event) => {
            if (event.button !== "left") return;
            event.preventDefault();
            this.onTrigger?.(this.buttons[index]);
        });
        this.labels.push(label);
        this.appendChild(label);
        return label;
    }
}
