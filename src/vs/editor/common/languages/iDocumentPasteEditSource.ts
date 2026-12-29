import type { ICancellationToken } from "../../../base/common/cancellation.ts";
import type { IRange } from "../core/iRange.ts";

import type { BulkEdit } from "./workspaceEdit.ts";

/** `[mime type, text]`: a terminal pastes text only, so an item is never a file. */
export type DataTransferEntries = readonly (readonly [mimeType: string, text: string])[];

export interface IDocumentPasteEditsRequest {
    /** `uri.toString()`. */
    readonly uri: string;
    readonly languageId: string;
    /** The provider reads the text from its own synced copy of this version. */
    readonly versionId: number;
    /** 0-based, what the paste replaces: one per caret. */
    readonly ranges: readonly IRange[];
    readonly dataTransfer: DataTransferEntries;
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
    /** Exact types or `type/*`; without a match the provider is not asked. */
    readonly pasteMimeTypes: readonly string[];
    /** `null` — the provider leaves the paste alone. */
    provideDocumentPasteEdits(
        request: IDocumentPasteEditsRequest,
        token: ICancellationToken,
    ): Promise<IDocumentPasteEditList | null>;
    /** Present only when the provider can; rejects when it failed. */
    resolveDocumentPasteEdit?(edit: DocumentPasteEdit, token: ICancellationToken): Promise<DocumentPasteEdit>;
}
