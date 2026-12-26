import type { ICancellationToken } from "../../../../base/common/cancellation.ts";
import type {
    ICoreInlineCompletionItem,
    IInlineCompletionRequest,
    InlineCompletionsProvider,
} from "../../../../editor/common/languages/iInlineCompletionSource.ts";

export interface IInlineCompletionsAnswer {
    readonly items: readonly ICoreInlineCompletionItem[];
    /** The providers forget the items, with their commands. */
    dispose(): void;
}

/**
 * upstream `provideInlineCompletions`: one request object and one token for all — the host merges the
 * calls into a single RPC. A failing provider means no completions.
 */
export async function provideInlineCompletions(
    providers: readonly InlineCompletionsProvider[],
    request: IInlineCompletionRequest,
    token: ICancellationToken,
): Promise<IInlineCompletionsAnswer> {
    const results = await Promise.all(
        providers.map((provider) => provider.provideInlineCompletions(request, token).catch(() => [])),
    );
    return {
        items: results.flat(),
        dispose: () => {
            providers.forEach((provider, index) => provider.disposeInlineCompletions?.(results[index]));
        },
    };
}
