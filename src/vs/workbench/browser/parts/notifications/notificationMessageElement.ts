import { DisplayLine } from "@tuidom/core/common/displayLine";
import { BoxConstraints, Size } from "@tuidom/core/common/geometryPromitives";
import type { TUIMouseEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import type { RenderContext } from "@tuidom/core/dom/tuiElement";
import { TUIElement } from "@tuidom/core/dom/tuiElement";

import { type ILink, parseLinkedText } from "../../../../base/common/linkedText.ts";
import { drawLinkedLine, type ILinkedSegment, linkAtColumn, LinkElement, wrapLinked } from "../../linkElement.ts";

/** Extension messages are long, but the screen corner is narrow. */
export const TOAST_TEXT_WIDTH = 46;

/** The rest is in the extension log. */
export const TOAST_MAX_LINES = 6;

/**
 * Wrapped by the visible text (link labels, not the markdown); extra lines are elided: a toast must not
 * grow to fill the screen.
 */
export function toastRows(nodes: readonly (string | ILink)[]): ILinkedSegment[][] {
    const rows = wrapLinked(nodes, TOAST_TEXT_WIDTH);
    if (rows.length <= TOAST_MAX_LINES) return rows;
    return [...rows.slice(0, TOAST_MAX_LINES - 1), [{ text: "…", link: -1 }]];
}

/**
 * Upstream `NotificationMessageRenderer`: the message with its `[label](href)` links (`parseLinkedText`)
 * drawn as links. A click on any cell of a label, or Enter/Space on a focused link, opens its `href`.
 * The text is painted here, the links are zero-size children that only hold the focus.
 */
export class NotificationMessageElement extends TUIElement {
    /** Only the links that are seen: one wholly in the elided tail is neither drawn nor focusable. */
    public readonly links: readonly LinkElement[];
    private readonly rows: readonly ILinkedSegment[][];

    public constructor(message: string, open: (href: string) => void) {
        super();
        const nodes = parseLinkedText(message).nodes;
        this.rows = toastRows(nodes);
        const shown = Math.max(-1, ...this.rows.flat().map((segment) => segment.link)) + 1;
        const hrefs = nodes.filter((node): node is ILink => typeof node !== "string").map((link) => link.href);
        this.links = hrefs.slice(0, shown).map((href) => {
            const link = new LinkElement(() => {
                open(href);
            });
            // The label is painted here: its focus look follows the link's focus.
            const repaint = (): void => {
                this.markDirty();
            };
            link.addEventListener("focus", repaint);
            link.addEventListener("blur", repaint);
            this.appendChild(link);
            return link;
        });
        this.addEventListener("click", (event) => {
            this.onClick(event);
        });
    }

    /** One line per row: the toast stacks it as a fixed-height row. */
    public get lineCount(): number {
        return this.rows.length;
    }

    /** The visible text, as the frame shows it. */
    public get lines(): readonly string[] {
        return this.rows.map((row) => row.map((segment) => segment.text).join(""));
    }

    public override getMaxIntrinsicWidth(_height: number): number {
        return Math.max(...this.lines.map((line) => new DisplayLine(line).displayWidth));
    }

    protected override performLayout(constraints: BoxConstraints): Size {
        const size = super.performLayout(constraints);
        for (const link of this.links) this.layoutChild(link, 0, 0, BoxConstraints.tight(new Size(0, 0)));
        return size;
    }

    public override render(context: RenderContext): void {
        super.render(context);
        for (const [y, row] of this.rows.entries()) {
            drawLinkedLine(context, this, { x: 0, y }, row, this.links, "notificationLink.foreground");
        }
    }

    private onClick(event: TUIMouseEvent): void {
        const row = this.rows.at(event.localY);
        if (row === undefined) return;
        const link = linkAtColumn(row, 0, event.localX);
        if (link >= 0) this.links[link].activate();
    }
}
