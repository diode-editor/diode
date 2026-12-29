import { BoxConstraints, Size } from "@tuidom/core/common/geometryPromitives";
import { TUIElement } from "@tuidom/core/dom/tuiElement";

import { QuickInputButtonBarElement } from "./quickInputButtonBarElement.ts";

/** Buttons never squeeze the query below this. */
const MIN_QUERY_WIDTH = 10;

/** The query line, the buttons at its end (`location: Input`) and the ones to the right of it (`Inline`). */
export class QuickPickQueryRowElement extends TUIElement {
    public readonly inputButtons = new QuickInputButtonBarElement();
    public readonly inlineButtons = new QuickInputButtonBarElement();

    public constructor(private readonly query: TUIElement) {
        super();
        for (const child of [query, this.inputButtons, this.inlineButtons]) this.appendChild(child);
    }

    protected override performLayout(constraints: BoxConstraints): Size {
        const size = super.performLayout(constraints);
        const room = size.width - MIN_QUERY_WIDTH;
        const inputWidth = this.inputButtons.fittingWidth(room);
        const inlineWidth = this.inlineButtons.fittingWidth(room - inputWidth);
        const queryWidth = size.width - inputWidth - inlineWidth;
        this.layoutChild(this.query, 0, 0, BoxConstraints.tight(new Size(queryWidth, 1)));
        this.layoutChild(this.inputButtons, queryWidth, 0, BoxConstraints.tight(new Size(inputWidth, 1)));
        this.layoutChild(
            this.inlineButtons,
            queryWidth + inputWidth,
            0,
            BoxConstraints.tight(new Size(inlineWidth, 1)),
        );
        return size;
    }
}
