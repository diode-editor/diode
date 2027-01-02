import { BoxConstraints, Size } from "@tuidom/core/common/geometryPromitives";
import { StyleFlags } from "@tuidom/core/common/styleFlags";
import { BORDER_THICKNESS } from "@tuidom/core/dom/borderStyle";
import type { TUIMouseEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import { RenderContext, TUIElement } from "@tuidom/core/dom/tuiElement";

import type { ILink, LinkedTextNode } from "../../../base/common/linkedText.ts";

import {
    HOVER_BOX_DEFAULT_MAX_WIDTH,
    HOVER_BOX_TEXT_X,
    hoverBoxSize,
    hoverTextWidth,
    hoverTextWidthIn,
    hoverVisibleLineCount,
    naturalWidth,
    WidthKeyedCache,
} from "./hoverBox.ts";
import { type ILinkedSegment, linkAtColumn, wrapLinked } from "./linkedLines.ts";

/** v1 height clamp: a long hover is truncated; scrolling is a separate task. */
export const HOVER_DEFAULT_MAX_HEIGHT = 12;

/** A section of the popup: plain text, or text with `[label](href)` links the caller already vetted. */
export type HoverBlock = string | readonly LinkedTextNode[];

interface IWrappedLines {
    readonly rows: readonly (readonly ILinkedSegment[])[];
    readonly separators: ReadonlySet<number>;
}

/** Upstream's hover is `white-space: pre-wrap` with the browser's default `tab-size`. */
const TAB_SIZE = 8;

function nodesText(nodes: readonly (string | { readonly label: string })[]): string {
    return nodes.map((node) => (typeof node === "string" ? node : node.label)).join("");
}

/**
 * `wrapText` collapses whitespace, and a code block (a CSS declaration, a nested `if`) would lose its indentation:
 * the indent is kept, and its continuation lines get it too; a tab in it goes to the next tab stop. An indent as
 * wide as the popup wraps as plain text. Links are numbered from `firstLink`, as {@link wrapLinked} does.
 */
export function wrapIndentedLinked(
    line: readonly (string | { readonly label: string })[],
    width: number,
    firstLink = 0,
): ILinkedSegment[][] {
    const text = nodesText(line);
    const lead = text.slice(0, text.length - text.replace(/^[ \t]+/, "").length);
    let column = 0;
    for (const char of lead) column = char === "\t" ? (Math.floor(column / TAB_SIZE) + 1) * TAB_SIZE : column + 1;
    const indent = " ".repeat(column);
    if (indent.length >= width) return wrapLinked(line, width, firstLink);
    return wrapLinked(line, width - indent.length, firstLink).map((row) => [{ text: indent, link: -1 }, ...row]);
}

export function wrapIndented(line: string, width: number): string[] {
    return wrapIndentedLinked([line], width).map((row) => row.map((segment) => segment.text).join(""));
}

/** The block's lines; a link's label is one line (a soft break in it is a space, as in markdown). */
function blockLines(block: HoverBlock): LinkedTextNode[][] {
    // Stryker disable next-line ConditionalExpression,StringLiteral: equivalent — a string iterates as its characters, which split into the same lines
    const nodes = typeof block === "string" ? [block] : block;
    const lines: LinkedTextNode[][] = [[]];
    for (const node of nodes) {
        if (typeof node !== "string") {
            lines[lines.length - 1].push({ ...node, label: node.label.replace(/\s*\n\s*/g, " ") });
            continue;
        }
        for (const [index, part] of node.split("\n").entries()) {
            if (index > 0) lines.push([]);
            lines[lines.length - 1].push(part);
        }
    }
    return lines;
}

function blockText(block: HoverBlock): string {
    return typeof block === "string" ? block : nodesText(block);
}

/**
 * Markdown never gets here: HoverService strips it. A link is drawn as upstream's hover `a`: `textLink.foreground`,
 * underlined (no hover look, as upstream); a click on its label calls {@link onDidClickLink}. Lives outside
 * tuidom: a per-char render on top of drawBox can't be expressed by composing primitives (like `quickPickFrameElement.ts`).
 */
export class HoverElement extends TUIElement {
    public maxWidth = HOVER_BOX_DEFAULT_MAX_WIDTH;
    public maxHeight = HOVER_DEFAULT_MAX_HEIGHT;

    /** `false`: the mouse goes through the popup to what is under it. */
    public takesMouse = true;

    /** Called with the link under a click; the popup stays open. */
    public onDidClickLink: ((link: ILink) => void) | null = null;

    private blocksValue: readonly HoverBlock[] = [];
    // Stryker disable next-line ArrayDeclaration: equivalent — read by index only after setBlocks numbered the links
    private linksValue: readonly ILink[] = [];
    /** Per block, its widest line: the layout asks for it several times a frame. */
    // Stryker disable next-line ArrayDeclaration: equivalent — an element without blocks does not ask for widths
    private naturalWidths: readonly number[] = [];
    private readonly wrapped = new WidthKeyedCache((textWidth) => this.wrap(textWidth));

    public constructor() {
        super();
        this.focusable = false;
        this.addEventListener("click", (event) => {
            this.onClick(event);
        });
    }

    public get isEmpty(): boolean {
        return this.blocksValue.length === 0;
    }

    public setBlocks(blocks: readonly HoverBlock[]): void {
        this.blocksValue = blocks.filter((block) => blockText(block).trim() !== "");
        this.naturalWidths = this.blocksValue.map((block) => naturalWidth(blockText(block)));
        this.linksValue = this.blocksValue.flatMap((block) =>
            typeof block === "string" ? [] : block.filter((node): node is ILink => typeof node !== "string"),
        );
        this.wrapped.clear();
        // Stryker disable next-line CallExpression: marking for repaint is unobservable in a unit test (the snapshot renders the tree afresh); the app frame checks that path
        this.markDirty();
    }

    public linesFor(textWidth: number): readonly string[] {
        return this.rowsFor(textWidth).map((row) => row.map((segment) => segment.text).join(""));
    }

    /** The wrapped lines as runs of text and of link labels. */
    public rowsFor(textWidth: number): readonly (readonly ILinkedSegment[])[] {
        return this.wrapped.get(textWidth).rows;
    }

    private wrap(textWidth: number): IWrappedLines {
        const rows: ILinkedSegment[][] = [];
        const separators = new Set<number>();
        let links = 0;
        for (const [index, block] of this.blocksValue.entries()) {
            if (index > 0) {
                separators.add(rows.length);
                rows.push([{ text: "─".repeat(Math.max(0, textWidth)), link: -1 }]);
            }
            for (const line of blockLines(block)) {
                rows.push(...wrapIndentedLinked(line, textWidth, links));
                links += line.filter((node) => typeof node !== "string").length;
            }
        }
        return { rows, separators };
    }

    private get boxSize(): Size {
        const textWidth = this.isEmpty ? null : hoverTextWidth(this.naturalWidths, this.maxWidth);
        return hoverBoxSize(textWidth, (width) => this.rowsFor(width).length, this.maxHeight);
    }

    protected override hitTestSelf(): boolean {
        return this.takesMouse;
    }

    public override getMinIntrinsicWidth(_height: number): number {
        return this.boxSize.width;
    }

    public override getMaxIntrinsicWidth(_height: number): number {
        return this.boxSize.width;
    }

    public override getMinIntrinsicHeight(_width: number): number {
        return this.boxSize.height;
    }

    public override getMaxIntrinsicHeight(_width: number): number {
        return this.boxSize.height;
    }

    protected override performLayout(constraints: BoxConstraints): Size {
        // A narrower screen wraps the text onto more rows: the height comes from the width really given.
        const width = Math.min(this.boxSize.width, constraints.maxWidth);
        const wrappedSize = hoverBoxSize(
            this.isEmpty ? null : hoverTextWidthIn(width),
            (textWidth) => this.rowsFor(textWidth).length,
            this.maxHeight,
        );
        const size = constraints.constrain(wrappedSize);
        super.performLayout(BoxConstraints.tight(size));
        return size;
    }

    public override render(context: RenderContext): void {
        // Stryker disable next-line ConditionalExpression: an empty popup lays out to 0×0, so the size gate below cuts it off too; this exit only names the reason
        if (this.isEmpty) return;
        const w = this.layoutSize.width;
        const h = this.layoutSize.height;
        /* v8 ignore start -- defensive: a non-empty element never lays out to zero */
        // Stryker disable next-line ConditionalExpression,EqualityOperator,LogicalOperator: the branch is unreachable, see the v8 ignore above
        if (w <= 0 || h <= 0) return;
        /* v8 ignore stop */

        const border = this.styleVar("editorHoverWidget.border");
        const background = this.styleVar("editorHoverWidget.background");
        context.drawBox(0, 0, w, h, { fg: border, bg: background, fill: true });

        const textWidth = hoverTextWidthIn(w);
        const { rows, separators } = this.wrapped.get(textWidth);
        const visible = hoverVisibleLineCount(rows.length, h);
        const text = { fg: this.styleVar("editorHoverWidget.foreground"), bg: background };
        // Stryker disable next-line ObjectLiteral: equivalent — drawBox already filled the row in the border color
        const separator = { fg: border, bg: background };
        const link = { fg: this.styleVar("textLink.foreground"), bg: background, style: StyleFlags.Underline };
        for (let i = 0; i < visible; i++) {
            let x = HOVER_BOX_TEXT_X;
            for (const segment of rows[i]) {
                const style = segment.link >= 0 ? link : separators.has(i) ? separator : text;
                // No `maxWidth`: rows are already wrapped to textWidth.
                x += context.drawText(x, BORDER_THICKNESS + i, segment.text, style);
            }
        }
    }

    private onClick(event: TUIMouseEvent): void {
        const rows = this.rowsFor(hoverTextWidthIn(this.layoutSize.width));
        const index = event.localY - BORDER_THICKNESS;
        if (index < 0 || index >= hoverVisibleLineCount(rows.length, this.layoutSize.height)) return;
        const link = linkAtColumn(rows[index], HOVER_BOX_TEXT_X, event.localX);
        if (link >= 0) this.onDidClickLink?.(this.linksValue[link]);
    }
}
