import { BoxConstraints, type Point, Size } from "@tuidom/core/common/geometryPromitives";
import type { TUIStyle } from "@tuidom/core/dom/styles/tuiStyle";
import { TUIElement } from "@tuidom/core/dom/tuiElement";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";

import type { QuickPickItemButton } from "../../../common/quickPickItem.ts";
import { TOGGLE_STYLE } from "../toggleStyle.ts";

import { DIMMED_WHEN_DISABLED } from "./quickInputDisabledStyle.ts";

/** A button of the input itself; Back is not one of them, it has its own flag, key and command. */
export interface QuickInputButton extends Readonly<QuickPickItemButton> {
    readonly location: "title" | "inline" | "input";
}

export const BUTTON_STYLE = { ...TOGGLE_STYLE, when: [...TOGGLE_STYLE.when, DIMMED_WHEN_DISABLED] };

/** A row of buttons. One that does not fit is left out whole: a cut label would be a button of unknown meaning. */
export class QuickInputButtonBarElement<T extends QuickPickItemButton = QuickInputButton> extends TUIElement {
    private readonly buttons = new Map<TUIElement | null, T>();

    public constructor(private readonly buttonStyle: TUIStyle = BUTTON_STYLE) {
        super();
    }

    /** Labels are reused by position: an update between a press and its release must not lose the click. */
    public setButtons(buttons: readonly T[]): void {
        const labels = [...this.buttons.keys()] as TextLabelElement[];
        for (const label of labels.splice(buttons.length)) {
            this.buttons.delete(label);
            this.removeChild(label);
        }
        for (const [index, button] of buttons.entries()) {
            const label = labels.at(index) ?? this.addLabel();
            this.buttons.set(label, button);
            label.setText(` ${button.label} `);
            label.setStyleState("checked", button.checked === true);
        }
    }

    /** The button an event landed on. */
    public buttonOf(target: TUIElement | null): T | undefined {
        return this.buttons.get(target);
    }

    /** The button drawn at a screen point and its first column; `left` and `width` are for a bar not revealed yet. */
    public buttonAt(
        point: Point,
        left = this.globalPosition.x,
        width = this.layoutSize.width,
    ): { readonly button: T; readonly x: number; readonly y: number } | undefined {
        const { y } = this.globalPosition;
        if (point.y !== y || point.x < left) return undefined;
        let x = left;
        for (const [label, labelWidth] of this.fittingWidths(width)) {
            const button = this.buttons.get(label);
            if (button !== undefined && point.x < x + labelWidth) return { button, x, y };
            x += labelWidth;
        }
        return undefined;
    }

    /** Columns taken by the buttons that fit into `available`. */
    public fittingWidth(available: number): number {
        return this.fittingWidths(available).reduce((sum, [, width]) => sum + width, 0);
    }

    protected override performLayout(constraints: BoxConstraints): Size {
        const size = super.performLayout(constraints);
        let x = 0;
        for (const [label, width] of this.fittingWidths(size.width)) {
            this.layoutChild(label, x, 0, BoxConstraints.tight(new Size(width, 1)));
            x += width;
        }
        return size;
    }

    /** Zero for a button that does not fit. */
    private fittingWidths(available: number): [TUIElement, number][] {
        let left = available;
        return ([...this.buttons.keys()] as TextLabelElement[]).map((label) => {
            const width = label.getMaxIntrinsicWidth(1);
            if (width > left) return [label, 0];
            left -= width;
            return [label, width];
        });
    }

    private addLabel(): TextLabelElement {
        // Stryker disable next-line StringLiteral: the only caller sets the text right away
        const label = new TextLabelElement("");
        label.style = this.buttonStyle;
        this.appendChild(label);
        return label;
    }
}
