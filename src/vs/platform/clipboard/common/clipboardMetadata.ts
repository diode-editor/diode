import { Emitter } from "../../../base/common/event.ts";
import { toLf } from "../../../base/common/toLf.ts";

export interface IClipboardTextMetadata {
    /** Every copy has its own. */
    readonly id: string;
    /** Line-paste marker: paste inserts the text as a line above the cursor line, not at the cursor position. */
    readonly isFromEmptySelection: boolean;
}

/**
 * Metadata is returned only when the text is the same up to its line breaks (terminals send their own): an externally
 * changed clipboard silently invalidates it.
 */
export class InMemoryClipboardMetadataManager {
    private lastCopiedText = "";
    private metadata: IClipboardTextMetadata | null = null;
    private readonly onDidSetEmitter = new Emitter<void>();
    /** A copy, wherever it was made: the metadata of the earlier one is gone. */
    public readonly onDidSet = this.onDidSetEmitter.event;

    public set(text: string, metadata: IClipboardTextMetadata): void {
        this.lastCopiedText = toLf(text);
        this.metadata = metadata;
        this.onDidSetEmitter.fire();
    }

    public get(text: string): IClipboardTextMetadata | null {
        return this.lastCopiedText === toLf(text) ? this.metadata : null;
    }
}

export const inMemoryClipboardMetadata = new InMemoryClipboardMetadataManager();
