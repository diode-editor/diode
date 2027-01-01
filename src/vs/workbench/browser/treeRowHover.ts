import { Point } from "@tuidom/core/common/geometryPromitives";
import type { TreeViewElement } from "@tuidom/elements/tree/treeViewElement";

import type {
    IManagedHoverTarget,
    ManagedHoverContent,
    ManagedHoverService,
} from "../services/hover/browser/managedHoverService.ts";

export type ITreeRowHoverService = Pick<ManagedHoverService, "enter" | "leave" | "hide" | "update">;

/**
 * Upstream `WorkbenchHoverDelegate("mouse")` of a tree's rows: the row under the mouse shows `contentOf` it in the
 * window's popup, at the mouse. The content is asked each time the popup draws it; no service — no popups.
 */
export class TreeRowHover<T> {
    private mouse = new Point(0, 0);
    /** The row the mouse entered last: whose tooltip the popup shows. */
    private target: IManagedHoverTarget | null = null;
    private row: T | null = null;
    /** The row was redrawn: as upstream's new row element, it hovers anew on the next mouse move. */
    // Stryker disable next-line BooleanLiteral: equivalent — with no row hovered yet there is nothing to hover anew
    private rehover = false;

    public constructor(
        tree: TreeViewElement<T>,
        private readonly service: ITreeRowHoverService | undefined,
        private readonly contentOf: (row: T) => ManagedHoverContent,
        /** For a row whose content is to be asked for first: then the answer is shown, not `contentOf`. */
        private readonly resolverOf?: (row: T) => IManagedHoverTarget["resolve"],
    ) {
        // Runs before `onHover`: the tree looks for the row in the event's default action.
        tree.addEventListener("mousemove", (event) => {
            this.mouse = new Point(event.screenX, event.screenY);
            if (this.rehover) this.hoverRow(this.row);
        });
        tree.onHover = (row) => {
            this.hoverRow(row);
        };
        tree.addEventListener("mousedown", () => {
            this.hide();
        });
    }

    /** The rows were redrawn from new data, or are out of sight. */
    public hide(): void {
        this.service?.hide(this.target);
    }

    /** After {@link hide}: the row still under the mouse opens its popup again on the next move. */
    public hoverAnew(): void {
        this.rehover = true;
    }

    /** What the rows' content is made of changed: an open popup shows the new one. */
    public update(): void {
        // Stryker disable next-line ConditionalExpression: equivalent — an open popup always has its target, so the service does nothing about null
        if (this.target !== null) this.service?.update(this.target);
    }

    private hoverRow(row: T | null): void {
        this.row = row;
        this.rehover = false;
        if (row === null) {
            this.service?.leave(this.target);
            return;
        }
        const { contentOf } = this;
        const anchor = (): Point => this.mouse;
        const resolve = this.resolverOf?.(row);
        this.target =
            resolve === undefined
                ? {
                      get content() {
                          return contentOf(row);
                      },
                      anchor,
                  }
                : { content: undefined, resolve, anchor };
        this.service?.enter(this.target);
    }
}
