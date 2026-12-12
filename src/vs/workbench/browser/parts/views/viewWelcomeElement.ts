import { BoxConstraints, Size } from "@tuidom/core/common/geometryPromitives";
import type { TUIMouseEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import type { TUIStyle } from "@tuidom/core/dom/styles/tuiStyle";
import type { RenderContext } from "@tuidom/core/dom/tuiElement";
import { TUIElement } from "@tuidom/core/dom/tuiElement";
import { ButtonElement } from "@tuidom/elements/button/buttonElement";
import { wrapText } from "@tuidom/elements/completionlist/completionDetailsElement";

import type { ILinkTarget } from "../../../services/opener/browser/openerService.ts";
import { drawLinkedLine, type ILinkedSegment, linkAtColumn, LinkElement, wrapLinked } from "../../linkElement.ts";

/** What a button or a link runs: a command by id (`[label](command:id)` in upstream `viewsWelcome`), or a URL. */
export type IViewWelcomeTarget = ILinkTarget;

/**
 * Upstream `precondition` of a `viewsWelcome` entry: the button or command link is dimmed and does nothing
 * while the clause is false ({@link ViewWelcomeElement.updateEnablement}).
 */
interface IEnablement {
    readonly enablement?: string;
}

/** A link inside a paragraph: its label is drawn underlined in the text and runs the target. */
export type IViewWelcomeLink = { readonly label: string } & IViewWelcomeTarget & IEnablement;

/**
 * Counterpart of an upstream `viewsWelcome` line. An empty line is a text block with `text: ""`: the
 * author places gaps, not the layout, otherwise "text, button below" and "text, gap, button" would be
 * indistinguishable. A paragraph is text with links in it.
 */
export type IViewWelcomeBlock =
    | { readonly kind: "text"; readonly text: string }
    | { readonly kind: "paragraph"; readonly nodes: readonly (string | IViewWelcomeLink)[] }
    | ({ readonly kind: "button"; readonly label: string } & IViewWelcomeTarget & IEnablement);

/**
 * Column of the section header and tree rows. The flat hint has no indent on purpose (in the
 * panel it would get cut off), but welcome text right at the edge reads poorly.
 */
const LEFT_PADDING = 1;

type WelcomeRow =
    | { readonly kind: "text"; readonly segments: readonly ILinkedSegment[] }
    | { readonly kind: "button"; readonly index: number };

interface IWelcomeButton {
    readonly element: ButtonElement;
    /** The button's own style (with its focus and hover variants), returned when it is enabled again. */
    readonly style: TUIStyle;
    readonly enablement?: string;
    enabled: boolean;
}

/** Upstream's disabled `Button`: dimmed, out of the Tab order. */
const DISABLED_BUTTON_STYLE: TUIStyle = { fg: "disabledForeground", bg: "button.secondaryBackground" };

/**
 * Text is painted directly, not via child labels: wrapping depends on the width from `performLayout`,
 * and changing the children or an attached label's text there is not allowed, as it freezes the frame.
 * So the only children are buttons and links, made once.
 */
export class ViewWelcomeElement extends TUIElement {
    private readonly buttons: IWelcomeButton[] = [];
    private readonly links: LinkElement[] = [];
    /** The link of each of {@link links}, for its `enablement`. */
    private readonly linkData: IViewWelcomeLink[] = [];

    public constructor(
        private readonly blocks: readonly IViewWelcomeBlock[],
        private readonly open: (target: IViewWelcomeTarget) => void,
    ) {
        super();
        this.style = { fg: "descriptionForeground" };
        for (const block of blocks) {
            if (block.kind === "paragraph") {
                for (const node of block.nodes) {
                    if (typeof node !== "string") this.addLink(node);
                }
                continue;
            }
            if (block.kind !== "button") continue;
            // Upstream welcome buttons are full-width and wrap their label in a narrow sidebar.
            const element = new ButtonElement(block.label, { wrap: true });
            const entry: IWelcomeButton = {
                element,
                style: element.style,
                enablement: block.enablement,
                enabled: true,
            };
            element.onActivate = () => {
                if (entry.enabled) open(block);
            };
            this.buttons.push(entry);
            this.appendChild(element);
        }
        this.addEventListener("click", (event) => {
            this.onClick(event);
        });
    }

    /** `false` when there are no buttons; the caller decides where focus goes. */
    public focusFirstButton(): boolean {
        const first = this.buttons.find((button) => button.element.focusable)?.element;
        if (first === undefined) return false;
        first.focus();
        return true;
    }

    /** Re-evaluates `enablement` of every button and link that has one (upstream, on each context change). */
    public updateEnablement(isEnabled: (enablement: string) => boolean): void {
        for (const button of this.buttons) {
            if (button.enablement === undefined) continue;
            const enabled = isEnabled(button.enablement);
            button.enabled = enabled;
            button.element.focusable = enabled;
            button.element.style = enabled ? button.style : DISABLED_BUTTON_STYLE;
        }
        // The link labels are painted here.
        this.markDirty();
        for (const [index, link] of this.links.entries()) {
            const enablement = this.linkData[index].enablement;
            if (enablement === undefined) continue;
            link.enabled = isEnabled(enablement);
            link.focusable = link.enabled;
        }
    }

    protected override performLayout(constraints: BoxConstraints): Size {
        const size = super.performLayout(constraints);
        const width = this.textWidth(size.width);
        for (const [y, row] of this.rowsFor(width).entries()) {
            if (row.kind !== "button") continue;
            const button = this.buttons[row.index].element;
            // A section shorter than its welcome clips the trailing buttons to zero height (nesting
            // invariant), as a pane view clips its trailing headers.
            const top = Math.min(y, size.height);
            const height = Math.min(button.getMaxIntrinsicHeight(width), size.height - top);
            this.layoutChild(button, LEFT_PADDING, top, BoxConstraints.loose(new Size(width, height)));
        }
        for (const link of this.links) this.layoutChild(link, 0, 0, BoxConstraints.tight(new Size(0, 0)));
        return size;
    }

    public override render(context: RenderContext): void {
        super.render(context);
        const width = this.textWidth(this.layoutSize.width);
        for (const [y, row] of this.rowsFor(width).entries()) {
            if (row.kind !== "text") continue;
            drawLinkedLine(context, this, { x: LEFT_PADDING, y }, row.segments, this.links, "textLink.foreground");
        }
    }

    private addLink(link: IViewWelcomeLink): void {
        const element = new LinkElement(() => {
            if (element.enabled) this.open(link);
        });
        // The label is painted here: its focus look follows the link's focus.
        const repaint = (): void => {
            this.markDirty();
        };
        element.addEventListener("focus", repaint);
        element.addEventListener("blur", repaint);
        this.links.push(element);
        this.linkData.push(link);
        this.appendChild(element);
    }

    /** A click on a link's label, on any of its rows; a click on a button is the button's. */
    private onClick(event: TUIMouseEvent): void {
        if (event.target !== this) return;
        const row = this.rowsFor(this.textWidth(this.layoutSize.width)).at(event.localY);
        if (row?.kind !== "text") return;
        const link = linkAtColumn(row.segments, LEFT_PADDING, event.localX);
        if (link >= 0) this.links[link].activate();
    }

    private textWidth(available: number): number {
        return Math.max(0, available - LEFT_PADDING);
    }

    /** No cache: there are only a few blocks, and a per-width cache would add a branch observable only by cost. */
    private rowsFor(width: number): readonly WelcomeRow[] {
        const rows: WelcomeRow[] = [];
        let buttonIndex = 0;
        let linkIndex = 0;
        for (const block of this.blocks) {
            if (block.kind === "button") {
                rows.push({ kind: "button", index: buttonIndex });
                // A wrapped label's further rows belong to the button: no text there.
                const height = this.buttons[buttonIndex].element.getMaxIntrinsicHeight(width);
                // Stryker disable next-line ObjectLiteral,StringLiteral: a filler row; an empty text row and a row of no kind both draw and click nothing
                for (let row = 1; row < height; row++) rows.push({ kind: "text", segments: [] });
                buttonIndex++;
                continue;
            }
            if (block.kind === "text") {
                // A gap (`text: ""`): wrapText returns a single empty line for it.
                for (const line of wrapText(block.text, width)) {
                    rows.push({ kind: "text", segments: [{ text: line, link: -1 }] });
                }
                continue;
            }
            for (const line of wrapLinked(block.nodes, width)) {
                const segments = line.map((segment) => ({
                    text: segment.text,
                    link: segment.link < 0 ? -1 : segment.link + linkIndex,
                }));
                rows.push({ kind: "text", segments });
            }
            linkIndex += block.nodes.filter((node) => typeof node !== "string").length;
        }
        return rows;
    }
}
