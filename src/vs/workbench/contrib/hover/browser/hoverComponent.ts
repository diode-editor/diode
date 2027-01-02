import { Point, Rect } from "@tuidom/core/common/geometryPromitives";
import type { OverlayAnchorPosition, OverlayLayer } from "@tuidom/core/dom/overlayLayer";

import { HOVER_BOX_DEFAULT_MAX_WIDTH } from "../../../../platform/hover/browser/hoverBox.ts";
import { HOVER_DEFAULT_MAX_HEIGHT, HoverElement } from "../../../../platform/hover/browser/hoverElement.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { Component } from "../../../browser/component.ts";
import { CaretAnchoredOverlay } from "../../../browser/parts/editor/caretAnchoredOverlay.ts";
import type { LayoutService } from "../../../services/layout/browser/layoutService.ts";
import { LayoutServiceDIToken } from "../../../services/layout/browser/layoutService.ts";

// Stryker disable next-line StringLiteral: token() returns a new Token and dependencies resolve by reference to it; the string inside is only a debug label
export const HoverComponentDIToken = token<HoverComponent>("HoverComponent");

export class HoverComponent extends Component {
    public static dependencies = [LayoutServiceDIToken] as const;

    public readonly view: HoverElement;

    private readonly overlay: CaretAnchoredOverlay;
    private readonly layer: OverlayLayer;

    public constructor(layoutService: LayoutService) {
        super();
        this.layer = layoutService.mainContainer.overlayLayer;
        this.view = new HoverElement();
        this.view.id = "hoverWidget";
        this.overlay = this.register(new CaretAnchoredOverlay(layoutService.mainContainer, this.view));
    }

    public isOpen(): boolean {
        return this.overlay.isOpen();
    }

    public setBlocks(blocks: readonly string[]): void {
        this.view.setBlocks(blocks);
    }

    /**
     * Re-anchor on every show, even with the popup open: the layer remembers the geometry at anchoring
     * time, and wider content without a re-anchor wouldn't fit the frame (a pitfall hit by the suggest panel).
     * `above` — `editor.hover.above`: the side to take when both have room. Without room on either the popup is cut
     * to the larger one: it never covers the row of the anchor.
     */
    public openAt(anchor: OverlayAnchorPosition, above: boolean): void {
        const { width, height } = this.layer.layoutSize;
        this.view.maxWidth = Math.min(HOVER_BOX_DEFAULT_MAX_WIDTH, width);
        this.view.maxHeight = Math.min(HOVER_DEFAULT_MAX_HEIGHT, Math.max(anchor.screenY, height - anchor.screenY - 1));
        this.overlay.openAt(anchor, above ? "aboveElseBelow" : "below");
    }

    public containsScreenCell(screenX: number, screenY: number): boolean {
        return this.screenRect.containsPoint(new Point(screenX, screenY));
    }

    /** In cells, from the nearest cell of the popup: 1 right next to it. */
    public distanceTo(screenX: number, screenY: number): number {
        const { x, y, right, bottom } = this.screenRect;
        const dx = Math.max(x - screenX, 0, screenX - (right - 1));
        const dy = Math.max(y - screenY, 0, screenY - (bottom - 1));
        return Math.hypot(dx, dy);
    }

    private get screenRect(): Rect {
        return new Rect(this.view.globalPosition, this.view.layoutSize);
    }

    public close(): void {
        this.overlay.close();
    }
}
