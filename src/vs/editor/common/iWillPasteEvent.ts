export interface IPaste {
    readonly text: string;
    /** See `EditorViewState.pasteText`. */
    readonly pasteOnNewLine: boolean;
}

/** Upstream `IClipboardPasteEvent`: a paste before its edit, whichever way the terminal delivered it. */
export interface IWillPasteEvent extends IPaste {
    /** The listener inserts the text itself; without it the editor does, right after the event. */
    setHandled(): void;
}
