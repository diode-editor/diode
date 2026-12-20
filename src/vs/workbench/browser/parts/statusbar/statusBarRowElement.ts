import { BoxConstraints, Size } from "@tuidom/core/common/geometryPromitives";
import { TUIElement } from "@tuidom/core/dom/tuiElement";

/**
 * The padding is not just spacing: the renderer never writes the bottom-right terminal cell
 * (hardware scroll, see terminalRenderer), so the right one keeps the last segment's characters out of it.
 */
const EDGE_PADDING = 1;

/** Upstream `.statusbar-item { max-width: 40vw }`: the status bar spans the terminal. */
const MAX_ITEM_SHARE = 0.4;

export interface IStatusBarRowLayout {
    /** Per item, in order; 0 is an item that did not fit and is hidden whole. */
    readonly left: readonly number[];
    readonly right: readonly number[];
}

/**
 * Upstream's flex rules in columns. Every item is capped at 40% of the bar. The left items never shrink:
 * upstream clips the first one that runs past the bar at its edge, here it is hidden whole, and so is
 * everything after it. The right ones wrap onto a hidden second line (`flex-wrap` with `row-reverse`): they
 * fill what the left side leaves from the rightmost, lowest priority, on, and the first one that does not
 * fit takes all those left of it along.
 */
export function layoutStatusBarRow(
    width: number,
    left: readonly number[],
    right: readonly number[],
): IStatusBarRowLayout {
    const cap = Math.floor(width * MAX_ITEM_SHARE);
    let room = width - EDGE_PADDING * 2;
    const fit = (natural: number): number => {
        const capped = Math.min(natural, cap);
        if (capped > room) {
            room = 0;
            return 0;
        }
        room -= capped;
        return capped;
    };
    const leftWidths = left.map(fit);
    const rightWidths = [...right].reverse().map(fit).reverse();
    return { left: leftWidths, right: rightWidths };
}

/** The status bar's single row: left items from the left edge, right items flush with the right one. */
export class StatusBarRowElement extends TUIElement {
    /** The children are the left items, then the right ones. */
    private leftCount = 0;

    public setItems(left: readonly TUIElement[], right: readonly TUIElement[]): void {
        this.leftCount = left.length;
        this.setChildren([...left, ...right]);
    }

    public leftItems(): readonly TUIElement[] {
        return this.getChildren().slice(0, this.leftCount);
    }

    public rightItems(): readonly TUIElement[] {
        return this.getChildren().slice(this.leftCount);
    }

    public override getMinIntrinsicWidth(): number {
        return 0;
    }

    public override getMaxIntrinsicWidth(height: number): number {
        return this.getChildren().reduce((sum, child) => sum + child.getMaxIntrinsicWidth(height), EDGE_PADDING * 2);
    }

    public override getMinIntrinsicHeight(): number {
        return 1;
    }

    public override getMaxIntrinsicHeight(): number {
        return 1;
    }

    protected override performLayout(constraints: BoxConstraints): Size {
        const size = super.performLayout(constraints);
        const natural = (items: readonly TUIElement[]): number[] => items.map((item) => item.getMaxIntrinsicWidth(1));
        const left = this.leftItems();
        const right = this.rightItems();
        const widths = layoutStatusBarRow(size.width, natural(left), natural(right));
        const place = (item: TUIElement, x: number, itemWidth: number): void => {
            this.layoutChild(item, x, 0, BoxConstraints.tight(new Size(itemWidth, size.height)));
        };
        let x = EDGE_PADDING;
        left.forEach((item, i) => {
            place(item, x, widths.left[i]);
            x += widths.left[i];
        });
        x = size.width - EDGE_PADDING - widths.right.reduce((sum, w) => sum + w, 0);
        right.forEach((item, i) => {
            place(item, x, widths.right[i]);
            x += widths.right[i];
        });
        return size;
    }
}
