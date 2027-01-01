import { DisplayLine } from "@tuidom/core/common/displayLine";
import { BoxConstraints, Size } from "@tuidom/core/common/geometryPromitives";
import { truncateEnd } from "@tuidom/core/common/textTruncation";
import { BORDER_THICKNESS } from "@tuidom/core/dom/borderStyle";
import { RenderContext, TUIElement } from "@tuidom/core/dom/tuiElement";

import { QuickInputButtonBarElement } from "./quickInputButtonBarElement.ts";
import { DISABLED_STATE } from "./quickInputDisabledStyle.ts";

/** Shared by the query, the message and list rows: separate literals left the query misaligned with the results. */
export const CONTENT_PAD = 1;

const BACK_GLYPH = "←";

/**
 * A title set into the border (`┤ Save As ├`) and a separator at a given row — things the engine's
 * `BoxContainerElement` can't do. The frame doesn't handle content padding: a `PaddingContainerElement`
 * inside provides it.
 */
export class QuickPickFrameElement extends TUIElement {
    /** Drawn in the border right of the title, in what the title leaves free. */
    public readonly titleButtons = new QuickInputButtonBarElement();

    private readonly child: TUIElement;
    private titleValue: string | undefined = undefined;
    /** In element coordinates; null means no separator. */
    private separatorRowValue: number | null = null;
    private backVisibleValue = false;
    /** Where the last frame drew the Back button; `null` when it did not fit or is off. */
    private backColumn: number | null = null;

    public constructor(child: TUIElement) {
        super();
        this.child = child;
        this.appendChild(child);
        this.appendChild(this.titleButtons);
    }

    public get title(): string | undefined {
        return this.titleValue;
    }

    public setTitle(value: string | undefined): void {
        if (this.titleValue === value) return;
        this.titleValue = value;
        this.markDirty();
    }

    public get backVisible(): boolean {
        return this.backVisibleValue;
    }

    public setBackVisible(value: boolean): void {
        // Stryker disable next-line ConditionalExpression: only saves a repaint, the frame comes out the same
        if (this.backVisibleValue === value) return;
        this.backVisibleValue = value;
        // Stryker disable next-line CallExpression: the only caller, the session, repaints the widget after each update
        this.markDirty();
    }

    /** In element coordinates. */
    public isBackButtonAt(x: number, y: number): boolean {
        return y === 0 && x === this.backColumn;
    }

    public setSeparatorRow(value: number | null): void {
        if (this.separatorRowValue === value) return;
        this.separatorRowValue = value;
        this.markDirty();
    }

    protected override performLayout(constraints: BoxConstraints): Size {
        const size = super.performLayout(constraints);
        const inner = new Size(
            Math.max(0, size.width - BORDER_THICKNESS * 2),
            Math.max(0, size.height - BORDER_THICKNESS * 2),
        );
        this.layoutChild(this.child, BORDER_THICKNESS, BORDER_THICKNESS, BoxConstraints.tight(inner));

        // The cap right of the buttons stands next to the corner; the one left of them keeps a line from the title.
        const capRight = size.width - 2;
        const title = this.placeTitle(size.width);
        const capLeftMin = title === null ? 1 : title.x + title.width + 2;
        const width = this.titleButtons.fittingWidth(capRight - capLeftMin - 1);
        this.layoutChild(this.titleButtons, capRight - width, 0, BoxConstraints.tight(new Size(width, 1)));
        return size;
    }

    /** `null` when there is no title or no room for it. */
    private placeTitle(w: number): { readonly label: string; readonly x: number; readonly width: number } | null {
        const title = [this.backVisibleValue ? BACK_GLYPH : "", this.titleValue ?? ""]
            .filter((part) => part !== "")
            .join(" ");
        // The two caps, the border corners and the label's spaces. Cut, not dropped: the title carries the Back arrow.
        const room = w - 6;
        if (title === "" || room <= 0) return null;
        const label = ` ${truncateEnd(title, room)} `;
        const width = new DisplayLine(label).displayWidth;
        return { label, x: Math.max(2, Math.floor((w - width) / 2)), width };
    }

    public override render(context: RenderContext): void {
        const w = this.layoutSize.width;
        const h = this.layoutSize.height;
        if (w < BORDER_THICKNESS * 2 || h < BORDER_THICKNESS * 2) return;

        const border = this.styleVar("quickPick.border");
        const background = this.styleVar("quickInput.background");

        // The separator is part of the box, not a separate loop: the spacer row doesn't paint
        // its background, so the line shows through from under the children.
        const separator = this.separatorRowValue;
        const separators = separator !== null && separator > 0 && separator < h - 1 ? [separator] : undefined;
        context.drawBox(0, 0, w, h, { fg: border, bg: background, fill: true, separators });

        this.backColumn = null;
        const title = this.placeTitle(w);
        if (title !== null) {
            const foreground = this.styleVar("quickPick.titleForeground");
            this.renderCaps(context, title.x, title.width, border, background);
            context.drawText(title.x, 0, title.label, { fg: foreground, bg: background });
            if (this.backVisibleValue) {
                // The leading space of the label comes first.
                this.backColumn = title.x + 1;
                if (this.hasStyleStateWithin(DISABLED_STATE)) {
                    const fg = this.styleVar("disabledForeground");
                    context.drawText(this.backColumn, 0, BACK_GLYPH, { fg, bg: background });
                }
            }
        }
        const buttons = this.titleButtons.layoutSize.width;
        if (buttons > 0) this.renderCaps(context, w - 2 - buttons, buttons, border, background);

        this.renderChildren(context);
    }

    /** `┤` and `├` around the `width` columns from `x`. */
    private renderCaps(context: RenderContext, x: number, width: number, fg: number, bg: number): void {
        context.setCell(x - 1, 0, { char: "┤", fg, bg });
        context.setCell(x + width, 0, { char: "├", fg, bg });
    }
}
