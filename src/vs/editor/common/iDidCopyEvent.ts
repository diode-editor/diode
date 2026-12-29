import type { IRange } from "./core/iRange.ts";

/** Upstream `IClipboardCopyEvent`: a copy or a cut, the latter before its edit. */
export interface IDidCopyEvent {
    /** The one in the metadata of the clipboard: tells a paste of this very copy. */
    readonly id: string;
    readonly sourceRanges: readonly IRange[];
}
