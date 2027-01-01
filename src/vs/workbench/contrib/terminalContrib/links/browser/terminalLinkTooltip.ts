import { Point } from "@tuidom/core/common/geometryPromitives";

import { assertReturnsDefined } from "../../../../../base/common/assert.ts";
import type {
    IManagedHoverTarget,
    ManagedHoverService,
} from "../../../../services/hover/browser/managedHoverService.ts";

import type { TerminalSurfaceLink } from "./terminalLinkSurface.ts";

/** The window's hover popup. */
export type TerminalLinkHover = Pick<ManagedHoverService, "enter" | "leave" | "hide" | "isOpen">;

/** The widget the links are drawn in: the popup opens next to it. */
export interface ITerminalLinkHost {
    readonly globalPosition: Point;
}

/** A viewport cell. */
export interface IViewportCell {
    readonly col: number;
    readonly row: number;
}

/**
 * The popup of the link under the pointer (upstream `TerminalLink.hover` and `TerminalLinkManager._showHover`): what
 * Ctrl+click does, above the link. A click on its label does the same.
 */
export class TerminalLinkTooltip {
    private host: ITerminalLinkHost | undefined;
    /** Kept after the pointer left the link: the mouse may be on the popup. */
    private target: IManagedHoverTarget | undefined;
    /** Where the pointer was when the popup of the hovered link was asked for; `undefined` — not asked yet. */
    private restCell: IViewportCell | undefined;

    /** `openAt` opens the link at an absolute buffer cell. */
    public constructor(
        private readonly hover: TerminalLinkHover,
        private readonly openAt: (x: number, y: number) => void,
    ) {}

    public attach(host: ITerminalLinkHost): void {
        this.host = host;
    }

    /**
     * The pointer came to a cell of the link: the popup waits for it to rest, a move to another cell starts the wait
     * over; once open, it stays while the pointer is on the link.
     */
    public pointerMoved(link: TerminalSurfaceLink, cell: IViewportCell, viewportY: number): void {
        const rest = this.restCell;
        if (rest !== undefined) {
            if (rest.col === cell.col && rest.row === cell.row) return;
            if (this.hover.isOpen()) return;
        }
        this.restCell = cell;
        const firstRow = Math.max(link.start.y - viewportY, 0);
        this.target = {
            content: [{ label: linkLabel(link), href: link.text }, " (ctrl + click)"],
            anchor: () => {
                // The pointer events that led here came through the widget.
                const origin = assertReturnsDefined(this.host).globalPosition;
                return new Point(origin.x + cell.col, origin.y + firstRow);
            },
            rows: link.end.y - viewportY - firstRow + 1,
            above: true,
            // By the cell, not the link: an extension's link is gone once its terminal was asked about another line.
            linkHandler: () => {
                this.hide();
                this.openAt(cell.col, viewportY + cell.row);
            },
        };
        this.hover.enter(this.target);
    }

    /** The pointer is off the link; it has a moment to get to the popup. */
    public linkLeft(): void {
        this.restCell = undefined;
        if (this.target !== undefined) this.hover.leave(this.target);
    }

    /** Closes the popup, or never opens it, until the pointer moves. */
    public hide(): void {
        if (this.target !== undefined) this.hover.hide(this.target);
    }
}

/** Upstream `TerminalLinkDetectorAdapter`: the extension's `tooltip`, else a label by the link's type. */
function linkLabel(link: TerminalSurfaceLink): string {
    switch (link.type) {
        case "LocalFile":
            return "Open file in editor";
        case "LocalFolderInWorkspace":
            return "Focus folder in explorer";
        case "External":
            // An empty tooltip is no tooltip, as upstream.
            return link.label === undefined || link.label === "" ? "Follow link" : link.label;
    }
}
