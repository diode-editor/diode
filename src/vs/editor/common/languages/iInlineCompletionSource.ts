import type { ICancellationToken } from "../../../base/common/cancellation.ts";
import type { IRange } from "../core/iRange.ts";

/** Upstream `SelectedSuggestionInfo`: what accepting the selected item of the suggest popup would do. */
export interface ISelectedSuggestionInfo {
    /** Replaced by `text` on accept. */
    readonly range: IRange;
    /** Of a snippet item, the text without the placeholder syntax. */
    readonly text: string;
}

export interface IInlineCompletionRequest {
    /** `uri.toString()`. */
    readonly uri: string;
    readonly languageId: string;
    /** The provider reads the text from its own synced copy of this version. */
    readonly versionId: number;
    /** 0-based. */
    readonly line: number;
    readonly character: number;
    /** Per the vscode contract, a provider may return several items on Invoke and one on Automatic. */
    readonly triggerKind: InlineCompletionTriggerKind;
    /** Absent while the suggest popup is closed. */
    readonly selectedSuggestionInfo?: ISelectedSuggestionInfo;
    /**
     * Ms. Sent with EVERY request rather than fixed when the source is created; otherwise
     * a settings change would only apply after a restart.
     */
    readonly timeoutMs?: number;
}

/** Values of `vscode.InlineCompletionTriggerKind`. */
export const InlineCompletionTriggerKind = {
    Invoke: 0,
    Automatic: 1,
} as const;

export type InlineCompletionTriggerKind =
    (typeof InlineCompletionTriggerKind)[keyof typeof InlineCompletionTriggerKind];

/** A `SnippetString` goes as its template with `isSnippet`, as upstream `insertText: { snippet }`. */
export interface ICoreInlineCompletionItem {
    readonly insertText: string;
    /** `insertText` is a snippet template: the ghost shows its text, accept inserts it as a snippet. */
    readonly isSnippet?: true;
    /** Shown only if the replaced text is a prefix of `filterText ?? insertText` (vscode.d.ts contract). */
    readonly filterText?: string;
    /** Within a single line; without it the text is inserted at the request cursor position. */
    readonly range?: IRange;
    readonly command?: IInlineCompletionCommand;
}

/** Run once the item is accepted. Its id and arguments stay with the provider, which also logs a failure. */
export interface IInlineCompletionCommand {
    run(): void;
}

/**
 * upstream `languages.InlineCompletionsProvider`. Cancelling `token` reaches the
 * extension provider, since ghost text may be backed by a paid LLM call.
 */
export interface InlineCompletionsProvider {
    provideInlineCompletions(
        request: IInlineCompletionRequest,
        token: ICancellationToken,
    ): Promise<readonly ICoreInlineCompletionItem[]>;
    /** The core no longer holds `items`, an answer of this provider: their commands will not run any more. */
    disposeInlineCompletions?(items: readonly ICoreInlineCompletionItem[]): void;
}
