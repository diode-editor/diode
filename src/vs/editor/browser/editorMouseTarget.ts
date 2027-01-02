import type { IPosition } from "../common/core/iPosition.ts";
import type { IInlineInsertion } from "../common/model/iInlineInsertion.ts";

/** Upstream `MouseTargetType.CONTENT_TEXT`: a character of the document, or a cell of an insertion at its point. */
export interface IEditorTextMouseTarget {
    readonly type: "text";
    readonly position: IPosition;
    /** Upstream `detail.injectedText`. */
    readonly injectedText?: IInlineInsertion | undefined;
}

/**
 * Upstream `IMouseTarget`. `empty` — past the end of a row or of the document; `gutter` — everything left of the text;
 * `viewZone` — a row of no document line (code lenses, the tail of a suggestion).
 */
export type EditorMouseTarget =
    | IEditorTextMouseTarget
    | { readonly type: "empty" | "gutter" | "viewZone"; readonly injectedText?: undefined };

export interface IScreenCell {
    readonly screenX: number;
    readonly screenY: number;
}

/** Upstream `IEditorMouseEvent`. A terminal does not report Meta with the mouse. */
export interface IEditorMouseEvent extends IScreenCell {
    readonly target: EditorMouseTarget;
    readonly ctrlKey: boolean;
}

/** Where the mouse went; `null` — it did not move, the editor left the frame (its tab was switched or closed). */
export type EditorMouseLeaveEvent = IScreenCell | null;
