import type { ICancellationToken } from "../../../base/common/cancellation.ts";
import type { Event } from "../../../base/common/event.ts";
import type { IMarkdownTooltip } from "../../../platform/hover/common/markdownPlainText.ts";
import type { IPosition } from "../core/iPosition.ts";
import type { IRange } from "../core/iRange.ts";
import type { ITextEdit } from "../core/iTextEdit.ts";
import type { ILanguageFeatureTarget } from "../languageFeatureRegistry.ts";
import type { ITextDocument } from "../model/iTextDocument.ts";

import type { CodeLensCommand } from "./iCodeLensSource.ts";

/** Values match upstream `languages.InlayHintKind`. */
export enum InlayHintKind {
    Type = 1,
    Parameter = 2,
}

/** upstream `string | IMarkdownString`: a string is shown literally. */
export type InlayHintTooltip = string | IMarkdownTooltip;

/**
 * upstream `languages.InlayHintLabelPart`. A Ctrl+click goes to `location`, without one runs `command`. `tooltip` is
 * carried, not used yet: there is no mouse hover on a hint (docs/TODO/InlayHintsCodeLens.md).
 */
export interface InlayHintLabelPart {
    readonly label: string;
    readonly tooltip?: InlayHintTooltip;
    readonly location?: { readonly uri: string; readonly range: IRange };
    /** The same upstream `languages.Command` as a lens has, with the same `run` for an extension's one. */
    readonly command?: CodeLensCommand;
}

/** upstream `languages.InlayHint`, 0-based like the rest of the core. `tooltip` is carried, not used. */
export interface InlayHint {
    readonly position: IPosition;
    readonly label: string | readonly InlayHintLabelPart[];
    readonly kind?: InlayHintKind;
    readonly paddingLeft?: boolean;
    readonly paddingRight?: boolean;
    readonly tooltip?: InlayHintTooltip;
    readonly textEdits?: readonly ITextEdit[];
}

/** What a resolve may complete; the rest of the hint stays as provided. */
export type InlayHintDetails = Pick<InlayHint, "label" | "tooltip" | "textEdits">;

/** upstream `languages.InlayHintList`: the controller disposes it once the hints are replaced. */
export interface InlayHintList {
    readonly hints: readonly InlayHint[];
    dispose(): void;
}

/** What crosses to the extension host: the core asks about a document, the wire about its identity. */
export interface IInlayHintsRequest {
    readonly uri: string;
    readonly languageId: string;
    readonly versionId: number;
    readonly range: IRange;
}

/** What a provider is asked about: `document.versionId` is the version the answer must describe. */
export interface IInlayHintsTarget extends ILanguageFeatureTarget {
    readonly document: ITextDocument;
}

type InlayHintsResult = InlayHintList | null | undefined;

/** upstream `languages.InlayHintsProvider`. `resolveInlayHint` goes through `InlayHintItem.resolve`. */
export interface InlayHintsProvider {
    /** Whose it is, for a person: the source of a failed command's notification. */
    readonly displayName?: string;
    provideInlayHints(
        model: IInlayHintsTarget,
        range: IRange,
        token: ICancellationToken,
    ): InlayHintsResult | Promise<InlayHintsResult>;
    resolveInlayHint?(
        hint: InlayHint,
        token: ICancellationToken,
    ): InlayHint | null | undefined | Promise<InlayHint | null | undefined>;
    readonly onDidChangeInlayHints?: Event<void>;
}
