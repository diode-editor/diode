import { truncateEnd } from "@tuidom/core/common/textTruncation";
import type { RenderContext } from "@tuidom/core/dom/tuiElement";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";

/**
 * A status bar segment: the entry's text between two edge spaces. Laid out narrower than its text, it ends in
 * an ellipsis inside those spaces, as upstream's `text-overflow: ellipsis` inside the label's padding.
 */
export class StatusBarItemLabel extends TextLabelElement {
    private entryText = "";

    public constructor() {
        super("  ");
    }

    /** An equal text is skipped: the label is not marked dirty for nothing. */
    public setEntryText(text: string): void {
        if (text === this.entryText) return;
        this.entryText = text;
        this.setText(` ${text} `);
    }

    /** A text that fits comes out of `truncateEnd` whole; the context clips to the label's own cells. */
    public override render(context: RenderContext): void {
        const width = this.layoutSize.width;
        const { fg, bg } = this.resolvedStyle;
        context.drawText(0, 0, ` ${truncateEnd(this.entryText, width - 2)} `, { fg, bg });
    }
}
