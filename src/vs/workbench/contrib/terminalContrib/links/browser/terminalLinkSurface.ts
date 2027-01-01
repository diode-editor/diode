import { Point } from "@tuidom/core/common/geometryPromitives";
import type { TerminalCell, TerminalMouseEventData } from "@tuidom/core/common/iTerminalSurface";
import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { assertReturnsDefined } from "../../../../../base/common/assert.ts";
import { onUnexpectedError } from "../../../../../base/common/errors.ts";
import { Emitter } from "../../../../../base/common/event.ts";
import { combinedDisposable, type IDisposable } from "../../../../../base/common/lifecycle.ts";
import type {
    IManagedHoverTarget,
    ManagedHoverService,
} from "../../../../services/hover/browser/managedHoverService.ts";
import type { ITerminalDecoratedSurface } from "../../../terminal/browser/terminalWidgetFactory.ts";
import type { ITerminalBuffer } from "../../../terminal/common/terminalBuffer.ts";
import { getXtermLineContent } from "../common/terminalLinkHelpers.ts";
import { isInCellRange, type ITerminalLink } from "../common/terminalLinkProvider.ts";

import type { ITerminalExternalLink } from "./terminalExternalLinkProvider.ts";

/** A file or folder link the editor opens, or a link an extension handles. */
export type TerminalSurfaceLink = ITerminalLink | ITerminalExternalLink;

/** On overlapping links the first one under the pointer wins. */
export interface ITerminalLinkSource {
    provideLinks(buffer: ITerminalBuffer, row: number): Promise<TerminalSurfaceLink[]>;
}

/** The window's hover popup. */
export type TerminalLinkHover = Pick<ManagedHoverService, "enter" | "leave" | "hide" | "isOpen">;

/** The widget the links are drawn in: the popup opens next to it. */
export interface ITerminalLinkHost {
    readonly globalPosition: Point;
}

/** A viewport cell. */
interface IViewportCell {
    readonly col: number;
    readonly row: number;
}

/** The hovered link's popup, and what the terminal looked like when it was asked for. */
interface ILinkTooltip {
    readonly target: IManagedHoverTarget;
    readonly link: TerminalSurfaceLink;
    readonly viewportY: number;
    /** The text of the link's rows. */
    readonly text: string;
}

/**
 * The session as the terminal widget sees it, plus links — the extensions' and files (upstream `TerminalLinkManager`
 * over xterm's link provider API): the link under the pointer is underlined and, once the pointer rests, has a popup
 * that says what Ctrl+click does. Ctrl+click opens the link on release, when the press and the release are on the
 * same link (xterm's `Linkifier._handleMouseUp`). A program that turned mouse tracking on (vim `mouse=a`, htop) owns
 * the mouse — then there are no links.
 */
export class TerminalLinkSurface implements ITerminalDecoratedSurface {
    private hovered: TerminalSurfaceLink | undefined;
    /** The link the quick pick points at; unlike the hover, the pointer and new output don't clear it. */
    private revealed: ITerminalLink | undefined;
    /** Viewport cell of the last pointer move; `undefined` after the pointer left the widget. */
    private pointer: IViewportCell | undefined;
    /** Only the latest lookup applies: detection is async and the pointer keeps moving. */
    private request = 0;
    /** Viewport cell of a Ctrl+left press, kept for its release. */
    private pressed: IViewportCell | undefined;
    /** Kept after the pointer left: the mouse may be on the popup. */
    private tooltip: ILinkTooltip | undefined;
    /** Where the pointer was when the popup of the hovered link was asked for; `undefined` — not asked yet. */
    private restCell: IViewportCell | undefined;
    private host: ITerminalLinkHost | undefined;
    private readonly onDidChangeHoverEmitter = new Emitter<void>();

    public constructor(
        private readonly session: ITerminalDecoratedSurface,
        private readonly links: ITerminalLinkSource,
        private readonly open: (link: TerminalSurfaceLink) => Promise<void>,
        private readonly hover: TerminalLinkHover,
    ) {}

    public attach(host: ITerminalLinkHost): void {
        this.host = host;
    }

    /** For tests and the frame: the underlined link. */
    public get hoveredLink(): TerminalSurfaceLink | undefined {
        return this.hovered;
    }

    /** Decorations over this one (the selection) read the buffer through it. */
    public get buffer(): ITerminalBuffer | undefined {
        return this.session.buffer;
    }

    public get isExited(): boolean {
        return this.session.isExited;
    }

    public get mouseEventsActive(): boolean {
        return this.session.mouseEventsActive;
    }

    public get applicationCursorKeys(): boolean {
        return this.session.applicationCursorKeys;
    }

    public get kittyKeyboardFlags(): number {
        return this.session.kittyKeyboardFlags;
    }

    public get scrollOffset(): number {
        return this.session.scrollOffset;
    }

    public get viewportRows(): number | undefined {
        return this.session.viewportRows;
    }

    public readCell(x: number, y: number, out: TerminalCell): boolean {
        if (!this.session.readCell(x, y, out)) return false;
        const hovered = this.hovered;
        const revealed = this.revealed;
        // Stryker disable next-line ConditionalExpression: a shortcut for the usual cell with no link to underline; the checks below are false then anyway
        if (hovered === undefined && revealed === undefined) return true;
        // Both links come from a lookup over the buffer, which stays.
        const row = assertReturnsDefined(this.session.buffer).viewportY + y;
        if (
            (hovered !== undefined && isInCellRange(hovered, x, row)) ||
            (revealed !== undefined && isInCellRange(revealed, x, row))
        ) {
            out.style |= StyleFlags.Underline;
        }
        return true;
    }

    public getCursor(): { x: number; y: number } | null {
        return this.session.getCursor();
    }

    public write(data: string): void {
        this.session.write(data);
    }

    public sendMouse(event: TerminalMouseEventData): void {
        if (this.session.mouseEventsActive) {
            this.pressed = undefined;
            this.dropHover();
            this.session.sendMouse(event);
            return;
        }
        this.pointer = { col: event.col, row: event.row };
        if (event.action === "down") this.hideTooltip();
        // Not while a button is held: a drag over a link selects its text.
        this.updateHover(event.action === "move" && event.button === "none");
        if (event.button === "left" && event.action === "down" && event.ctrl) {
            this.pressed = { col: event.col, row: event.row };
            return;
        }
        if (event.button === "left" && event.action === "up" && this.pressed !== undefined) {
            const pressed = this.pressed;
            this.pressed = undefined;
            this.activate(pressed, { col: event.col, row: event.row });
            return;
        }
        this.session.sendMouse(event);
    }

    public scrollLines(delta: number): void {
        this.session.scrollLines(delta);
    }

    public resize(cols: number, rows: number): void {
        this.session.resize(cols, rows);
    }

    /**
     * The widget's subscription also carries hover changes; new output or scrolling re-checks the hover. The popup
     * closes when the view scrolled or the link's rows changed (upstream `onInvalidated`), until the pointer moves.
     */
    public onUpdate(cb: () => void): IDisposable {
        return combinedDisposable(
            this.session.onUpdate(() => {
                if (this.session.mouseEventsActive) this.dropHover();
                else if (this.isTooltipStale()) this.hideTooltip();
                if (this.hovered !== undefined) this.updateHover(false);
                cb();
            }),
            this.onDidChangeHoverEmitter.event(cb),
        );
    }

    public onExit(cb: (exitCode: number) => void): IDisposable {
        return this.session.onExit(cb);
    }

    public pointerLeft(): void {
        this.pointer = undefined;
        this.clearHover();
    }

    /** Underlines the link until the next call; `undefined` removes the underline. */
    public setRevealedLink(link: ITerminalLink | undefined): void {
        if (linkKey(this.revealed) === linkKey(link)) return;
        this.revealed = link;
        this.onDidChangeHoverEmitter.fire();
    }

    private clearHover(): void {
        this.request++;
        this.setHover(undefined);
    }

    /** A program took the mouse: no grace for a popup the mouse may be on its way to. */
    private dropHover(): void {
        this.hideTooltip();
        this.clearHover();
    }

    private updateHover(withTooltip: boolean): void {
        const pointer = this.pointer;
        if (pointer === undefined) return;
        // The rejection path is for a bug, not for I/O: `linkAt` reports a provider failure itself.
        void this.linkAt(pointer.col, pointer.row).then((link) => {
            if (link === null) return;
            this.setHover(link);
            if (withTooltip && link !== undefined) this.scheduleTooltip(link, pointer);
        }, onUnexpectedError);
    }

    /**
     * Upstream `TerminalLink.hover`: the popup waits for the pointer to rest, a move to another cell starts the wait
     * over; once open, it stays while the pointer is on the link.
     */
    private scheduleTooltip(link: TerminalSurfaceLink, cell: IViewportCell): void {
        const rest = this.restCell;
        if (rest !== undefined) {
            if (rest.col === cell.col && rest.row === cell.row) return;
            if (this.hover.isOpen()) return;
        }
        this.restCell = cell;
        // The link comes from a lookup over the buffer, which stays.
        const buffer = assertReturnsDefined(this.session.buffer);
        const viewportY = buffer.viewportY;
        const firstRow = Math.max(link.start.y - viewportY, 0);
        const target: IManagedHoverTarget = {
            content: [{ label: linkLabel(link), href: link.text }, " (ctrl + click)"],
            anchor: () => {
                // The pointer events that led here came through the widget.
                const origin = assertReturnsDefined(this.host).globalPosition;
                return new Point(origin.x + cell.col, origin.y + firstRow);
            },
            rows: link.end.y - viewportY - firstRow + 1,
            above: true,
            // Asked for anew, as by Ctrl+click: an extension's link is gone once its terminal was asked about another line.
            linkHandler: () => {
                this.hideTooltip();
                this.openLinkAt(buffer, cell.col, viewportY + cell.row, () => true);
            },
        };
        this.tooltip = { target, link, viewportY, text: linkRowsText(buffer, link) };
        this.hover.enter(target);
    }

    private isTooltipStale(): boolean {
        const tooltip = this.tooltip;
        const buffer = this.session.buffer;
        if (tooltip === undefined || buffer === undefined) return false;
        return buffer.viewportY !== tooltip.viewportY || linkRowsText(buffer, tooltip.link) !== tooltip.text;
    }

    private hideTooltip(): void {
        if (this.tooltip !== undefined) this.hover.hide(this.tooltip.target);
    }

    /** Not superseded by later pointer moves: a click is never dropped. */
    private activate(pressed: IViewportCell, released: IViewportCell): void {
        const buffer = this.session.buffer;
        if (buffer === undefined || !isInGrid(buffer, pressed) || !isInGrid(buffer, released)) return;
        this.openLinkAt(buffer, pressed.col, buffer.viewportY + pressed.row, (link) =>
            isInCellRange(link, released.col, buffer.viewportY + released.row),
        );
    }

    private openLinkAt(
        buffer: ITerminalBuffer,
        x: number,
        y: number,
        accepts: (link: TerminalSurfaceLink) => boolean,
    ): void {
        void this.links
            .provideLinks(buffer, y)
            .then(async (links) => {
                const link = links.find((candidate) => isInCellRange(candidate, x, y));
                if (link !== undefined && accepts(link)) await this.open(link);
            })
            .catch(onUnexpectedError);
    }

    /** `null` — a newer lookup superseded this one. */
    private async linkAt(col: number, row: number): Promise<TerminalSurfaceLink | undefined | null> {
        const request = ++this.request;
        const buffer = this.session.buffer;
        if (buffer === undefined || !isInGrid(buffer, { col, row })) return undefined;
        const y = buffer.viewportY + row;
        let links: TerminalSurfaceLink[];
        try {
            links = await this.links.provideLinks(buffer, y);
        } catch (error) {
            onUnexpectedError(error);
            return null;
        }
        if (request !== this.request) return null;
        return links.find((link) => isInCellRange(link, col, y));
    }

    private setHover(link: TerminalSurfaceLink | undefined): void {
        if (linkKey(this.hovered) === linkKey(link)) return;
        this.hovered = link;
        this.restCell = undefined;
        if (this.tooltip !== undefined) this.hover.leave(this.tooltip.target);
        this.onDidChangeHoverEmitter.fire();
    }
}

/** A pty's grid can be smaller than the widget (`onDidOverrideDimensions`): the field around it has no links. */
function isInGrid(buffer: ITerminalBuffer, cell: IViewportCell): boolean {
    return cell.col < buffer.cols && cell.row < buffer.rows;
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

function linkRowsText(buffer: ITerminalBuffer, link: TerminalSurfaceLink): string {
    return getXtermLineContent(buffer, link.start.y, link.end.y, buffer.cols);
}

/** The same for the same link found again: new output re-checks the hover without a redraw. */
function linkKey(link: TerminalSurfaceLink | undefined): string | undefined {
    return (
        link &&
        `${link.text}@${String(link.start.x)},${String(link.start.y)}-${String(link.end.x)},${String(link.end.y)}`
    );
}
