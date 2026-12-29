import type { ICancellationToken } from "../../../base/common/cancellation.ts";
import type { IRange } from "../core/iRange.ts";

import type { BulkEdit } from "./workspaceEdit.ts";

/**
 * A terminal pastes text only, so an item is never a file. `id` is of an item from
 * {@link DocumentPasteEditProvider.prepareDocumentPaste}: its extension gets the very object back by it.
 */
export type DataTransferEntries = readonly (readonly [mimeType: string, text: string, id?: string])[];

export interface IDocumentPasteRequest {
    /** `uri.toString()`. */
    readonly uri: string;
    readonly languageId: string;
    /** The provider reads the text from its own synced copy of this version. */
    readonly versionId: number;
    /** 0-based: what was copied, or what the paste replaces, one per caret. */
    readonly ranges: readonly IRange[];
}

/** Upstream `languages.DocumentPasteTriggerKind`. */
export const DocumentPasteTriggerKind = { Automatic: 0, PasteAs: 1 } as const;
export type DocumentPasteTriggerKind = (typeof DocumentPasteTriggerKind)[keyof typeof DocumentPasteTriggerKind];

export interface IDocumentPasteEditsRequest extends IDocumentPasteRequest {
    readonly dataTransfer: DataTransferEntries;
    readonly triggerKind: DocumentPasteTriggerKind;
    /** The kind asked for by "Paste As..."; the edits of others are of no use. */
    readonly only?: string;
}

/** What {@link DocumentPasteEditProvider.resolveDocumentPasteEdit} may change. */
export interface IDocumentPasteEditContent {
    /** Goes in at every range of the request; empty: only {@link additionalEdit} applies. */
    readonly insertText: string | { readonly snippet: string };
    readonly additionalEdit?: BulkEdit;
}

/** Upstream `languages.DocumentPasteEdit`; kinds are dot-separated scopes. */
export interface DocumentPasteEdit extends IDocumentPasteEditContent {
    readonly title: string;
    readonly kind: string;
    /** The edits of these kinds go before this one. */
    readonly yieldTo?: readonly string[];
}

export interface IDocumentPasteEditList {
    readonly edits: readonly DocumentPasteEdit[];
    /** The edits will not be resolved any more. */
    dispose(): void;
}

/** Upstream `languages.DocumentPasteEditProvider`. */
export interface DocumentPasteEditProvider {
    /** What {@link prepareDocumentPaste} may add. */
    readonly copyMimeTypes: readonly string[];
    /** Exact types or `type/*`; without a match the provider is not asked. */
    readonly pasteMimeTypes: readonly string[];
    /** "Paste As..." with a kind asks only the providers that named a kind within it. */
    readonly providedPasteEditKinds: readonly string[];
    /** On copy and cut: the items a paste of this text brings along. `null` — none. */
    prepareDocumentPaste?(
        request: IDocumentPasteRequest,
        token: ICancellationToken,
    ): Promise<DataTransferEntries | null>;
    /** `null` — the provider leaves the paste alone. */
    provideDocumentPasteEdits(
        request: IDocumentPasteEditsRequest,
        token: ICancellationToken,
    ): Promise<IDocumentPasteEditList | null>;
    /** Present only when the provider can; rejects when it failed. */
    resolveDocumentPasteEdit?(edit: DocumentPasteEdit, token: ICancellationToken): Promise<DocumentPasteEdit>;
}
