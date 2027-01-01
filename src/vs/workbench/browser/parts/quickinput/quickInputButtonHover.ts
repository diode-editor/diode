import { Point } from "@tuidom/core/common/geometryPromitives";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";

import type { IManagedHoverTarget, ManagedHoverService } from "../../../services/hover/browser/managedHoverService.ts";

export type QuickInputHoverService = Pick<ManagedHoverService, "enter" | "leave" | "hide">;

/** A button on the screen: itself, by identity, and its first cell. */
export interface IQuickInputButtonSpot {
    readonly button: { readonly tooltip?: string };
    readonly x: number;
    readonly y: number;
}

/**
 * Upstream `quickInputButtonToAction`: a button's tooltip is its managed hover. By geometry, as a click on an item's
 * button: the rows of the list get no mouse events.
 */
export class QuickInputButtonHover {
    /** The button the mouse entered last; stays while a press keeps its popup closed. */
    private hovered: { readonly button: object; readonly target: IManagedHoverTarget } | null = null;

    public constructor(
        picker: TUIElement,
        private readonly service: QuickInputHoverService,
        private readonly spotAt: (point: Point) => IQuickInputButtonSpot | undefined,
    ) {
        picker.addEventListener("mousemove", (event) => {
            this.moveTo(this.spotAt(new Point(event.screenX, event.screenY)));
        });
        picker.addEventListener("mouseleave", () => {
            this.moveTo(undefined);
        });
        picker.addEventListener("mousedown", () => {
            if (this.hovered !== null) this.service.hide(this.hovered.target);
        });
    }

    /** The button may be gone or elsewhere: as upstream's new element, it hovers anew on the next mouse move. */
    public reset(): void {
        if (this.hovered === null) return;
        this.service.hide(this.hovered.target);
        this.hovered = null;
    }

    private moveTo(spot: IQuickInputButtonSpot | undefined): void {
        if (spot?.button === this.hovered?.button) return;
        if (this.hovered !== null) this.service.leave(this.hovered.target);
        this.hovered = null;
        if (spot === undefined) return;
        const { button, x, y } = spot;
        const target = { content: button.tooltip, anchor: () => new Point(x, y), above: true };
        this.hovered = { button, target };
        this.service.enter(target);
    }
}
