import type { TerminalCell, TerminalMouseEventData } from "@tuidom/core/common/iTerminalSurface";
import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { assertReturnsDefined } from "../../../../../base/common/assert.ts";
import { onUnexpectedError } from "../../../../../base/common/errors.ts";
import { Emitter } from "../../../../../base/common/event.ts";
import { combinedDisposable, type IDisposable } from "../../../../../base/common/lifecycle.ts";
import type { ITerminalDecoratedSurface } from "../../../terminal/browser/terminalWidgetFactory.ts";
import type { ITerminalBuffer } from "../../../terminal/common/terminalBuffer.ts";
import { getXtermLineContent } from "../common/terminalLinkHelpers.ts";
import { getWrappedLine, isInCellRange, type ITerminalLink } from "../common/terminalLinkProvider.ts";

import { type ITerminalExternalLink, MAX_LINK_LENGTH } from "./terminalExternalLinkProvider.ts";
import {
    type ITerminalLinkHost,
    type IViewportCell,
    type TerminalLinkHover,
    TerminalLinkTooltip,
} from "./terminalLinkTooltip.ts";

/** A file or folder link the editor opens, or a link an extension handles. */
export type TerminalSurfaceLink = ITerminalLink | ITerminalExternalLink;

/** On overlapping links the first one under the pointer wins. */
export interface ITerminalLinkSource {
    provideLinks(buffer: ITerminalBuffer, row: number): Promise<TerminalSurfaceLink[]>;
}

/** What the hovered link was found in: as long as it is the same, so is the link. */
interface IHoverContext {
    readonly link: TerminalSurfaceLink;
    readonly viewportY: number;
    readonly line: string | undefined;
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
    /** Kept after the pointer left: the popup may still be open. */
    private context: IHoverContext | undefined;
    private readonly tooltip: TerminalLinkTooltip;
    private readonly onDidChangeHoverEmitter = new Emitter<void>();

    public constructor(
        private readonly session: ITerminalDecoratedSurface,
        private readonly links: ITerminalLinkSource,
        private readonly open: (link: TerminalSurfaceLink) => Promise<void>,
        hover: TerminalLinkHover,
    ) {
        this.tooltip = new TerminalLinkTooltip(hover, (x, y) => {
            this.openLinkAt(x, y);
        });
    }

    public attach(host: ITerminalLinkHost): void {
        this.tooltip.attach(host);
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
        if (event.action === "down") this.tooltip.hide();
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
     * closes when the view scrolled or the link's line changed (upstream `onInvalidated`), until the pointer moves.
     */
    public onUpdate(cb: () => void): IDisposable {
        return combinedDisposable(
            this.session.onUpdate(() => {
                if (this.session.mouseEventsActive) this.dropHover();
                else this.recheckHover();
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
        this.tooltip.hide();
        this.clearHover();
    }

    private recheckHover(): void {
        const context = this.context;
        if (context !== undefined) {
            const buffer = assertReturnsDefined(this.session.buffer);
            if (buffer.viewportY === context.viewportY && linkLineText(buffer, context.link) === context.line) return;
            this.context = undefined;
            this.tooltip.hide();
        }
        // No context with a link hovered: a lookup is on its way, over what was there before this update.
        if (this.hovered !== undefined) this.updateHover(false);
    }

    private updateHover(withTooltip: boolean): void {
        const pointer = this.pointer;
        if (pointer === undefined) return;
        // The rejection path is for a bug, not for I/O: `linkAt` reports a provider failure itself.
        void this.linkAt(pointer.col, pointer.row).then((link) => {
            if (link === null) return;
            this.setHover(link);
            if (link === undefined) return;
            const buffer = assertReturnsDefined(this.session.buffer);
            this.context = { link, viewportY: buffer.viewportY, line: linkLineText(buffer, link) };
            if (withTooltip) this.tooltip.pointerMoved(link, pointer, buffer.viewportY);
        }, onUnexpectedError);
    }

    /** Not superseded by later pointer moves: a click is never dropped. */
    private activate(pressed: IViewportCell, released: IViewportCell): void {
        const buffer = this.session.buffer;
        if (buffer === undefined || !isInGrid(buffer, pressed) || !isInGrid(buffer, released)) return;
        this.openLinkAt(pressed.col, buffer.viewportY + pressed.row, (link) =>
            isInCellRange(link, released.col, buffer.viewportY + released.row),
        );
    }

    private openLinkAt(x: number, y: number, accepts: (link: TerminalSurfaceLink) => boolean = () => true): void {
        // Links come from a lookup over the buffer, which stays.
        void this.findLink(assertReturnsDefined(this.session.buffer), x, y)
            .then(async (link) => {
                if (link !== undefined && accepts(link)) await this.open(link);
            })
            .catch(onUnexpectedError);
    }

    private async findLink(buffer: ITerminalBuffer, x: number, y: number): Promise<TerminalSurfaceLink | undefined> {
        const links = await this.links.provideLinks(buffer, y);
        return links.find((link) => isInCellRange(link, x, y));
    }

    /** `null` — a newer lookup superseded this one. */
    private async linkAt(col: number, row: number): Promise<TerminalSurfaceLink | undefined | null> {
        const request = ++this.request;
        const buffer = this.session.buffer;
        if (buffer === undefined || !isInGrid(buffer, { col, row })) return undefined;
        const y = buffer.viewportY + row;
        try {
            const link = await this.findLink(buffer, col, y);
            return request === this.request ? link : null;
        } catch (error) {
            onUnexpectedError(error);
            return null;
        }
    }

    private setHover(link: TerminalSurfaceLink | undefined): void {
        if (linkKey(this.hovered) === linkKey(link)) return;
        this.hovered = link;
        this.tooltip.linkLeft();
        this.onDidChangeHoverEmitter.fire();
    }
}

/** A pty's grid can be smaller than the widget (`onDidOverrideDimensions`): the field around it has no links. */
function isInGrid(buffer: ITerminalBuffer, cell: IViewportCell): boolean {
    return cell.col < buffer.cols && cell.row < buffer.rows;
}

/** The text of the whole wrapped line the link is on. */
function linkLineText(buffer: ITerminalBuffer, link: TerminalSurfaceLink): string | undefined {
    const wrapped = getWrappedLine(buffer, link.start.y, MAX_LINK_LENGTH);
    return wrapped && getXtermLineContent(buffer, wrapped.startLine, wrapped.endLine, buffer.cols);
}

/** The same for the same link found again: new output re-checks the hover without a redraw. */
function linkKey(link: TerminalSurfaceLink | undefined): string | undefined {
    return (
        link &&
        `${link.text}@${String(link.start.x)},${String(link.start.y)}-${String(link.end.x)},${String(link.end.y)}`
    );
}
