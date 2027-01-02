import type { ICancellationToken } from "../../../../base/common/cancellation.ts";
import type { IEditorMouseEvent, IEditorTextMouseTarget } from "../../../../editor/browser/editorMouseTarget.ts";
import { positionsEqual } from "../../../../editor/common/core/iPosition.ts";
import { type IRange, rangeContainsPosition } from "../../../../editor/common/core/iRange.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";

/** Upstream `HoverStartSource`. */
export type HoverSource = "mouse" | "keyboard";

/** Upstream `HoverAnchor`: what the hover is about, and where it opens. */
export interface IHoverAnchor {
    readonly target: IEditorTextMouseTarget;
    /** The highest wins among the participants' suggestions; the text under the mouse is 0. */
    readonly priority: number;
    /** Upstream `HoverForeignElementAnchor.owner`: only this participant is asked. */
    readonly owner?: IEditorHoverParticipant;
}

/** Upstream `IHoverPart`. */
export interface IHoverPart {
    /** Where the part applies, ends included: a move along the line keeps the parts that hold the new position. */
    readonly range: IRange;
    /** Plain text, drawn with a line between the blocks. */
    readonly blocks: readonly string[];
}

/** Upstream `IEditorHoverParticipant`: one source of the hover's content. */
export interface IEditorHoverParticipant {
    /** The order of the content, top to bottom; upstream's numbers. */
    readonly hoverOrdinal: number;
    suggestHoverAnchor?(editor: TextEditorPane, event: IEditorMouseEvent): IHoverAnchor | null;
    computeSync(editor: TextEditorPane, anchor: IHoverAnchor): readonly IHoverPart[];
    /** One promise per source, in the order of the content; must not reject. */
    computeAsync?(
        editor: TextEditorPane,
        anchor: IHoverAnchor,
        token: ICancellationToken,
    ): readonly Promise<readonly IHoverPart[]>[];
}

/** Upstream `HoverAnchor.equals`. */
export function sameAnchor(a: IHoverAnchor, b: IHoverAnchor): boolean {
    return a.owner === b.owner && positionsEqual(a.target.position, b.target.position);
}

/** Upstream `HoverAnchor.canAdoptVisibleHover`: the open hover of `previous` may stay, less the parts that do not apply. */
export function canAdoptVisibleHover(anchor: IHoverAnchor, previous: IHoverAnchor): boolean {
    return anchor.owner === previous.owner && anchor.target.position.line === previous.target.position.line;
}

/** Upstream `IHoverPart.isValidForHoverAnchor`. */
export function isValidForAnchor(part: IHoverPart, anchor: IHoverAnchor): boolean {
    return rangeContainsPosition(part.range, anchor.target.position);
}

/**
 * Upstream `ContentHoverWidgetWrapper._findHoverAnchorCandidates`. Past the end of a line there is no hover: upstream's
 * tolerance is half a character, less than a cell.
 */
export function findHoverAnchor(
    participants: readonly IEditorHoverParticipant[],
    editor: TextEditorPane,
    event: IEditorMouseEvent,
): IHoverAnchor | null {
    const candidates = participants
        .map((participant) => participant.suggestHoverAnchor?.(editor, event) ?? null)
        .filter((anchor) => anchor !== null);
    if (event.target.type === "text") candidates.push({ target: event.target, priority: 0 });
    return candidates.sort((a, b) => b.priority - a.priority).at(0) ?? null;
}
