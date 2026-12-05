import type { ICancellationToken } from "../../../../base/common/cancellation.ts";
import type {
    CompletionItemProvider,
    ICompletionRequest,
    ICoreCompletionItem,
} from "../../../../editor/common/languages/iCompletionSource.ts";

export interface ICompletionsFromProviders {
    readonly items: readonly ICoreCompletionItem[];
    readonly isIncomplete: boolean;
    readonly providerOf: ReadonlyMap<ICoreCompletionItem, CompletionItemProvider>;
}

/** Providers of one selector score: whom to ask, and whether the group already holds items a retrigger kept. */
export interface ICompletionGroup {
    readonly asked: readonly CompletionItemProvider[];
    readonly holdsItems: boolean;
}

/**
 * Upstream `provideSuggestionItems`: the groups go best score first, and the first one that adds an item — or
 * holds kept ones — ends the request, so a `*` provider is not asked in a document whose language providers
 * answered. `alongside` (the snippets) is asked in parallel, outside the groups. `group` — the index of the group
 * that answered, `groups.length` when none did.
 */
export async function provideCompletionGroups(
    groups: readonly ICompletionGroup[],
    alongside: readonly CompletionItemProvider[],
    request: ICompletionRequest,
    token: ICancellationToken,
): Promise<ICompletionsFromProviders & { readonly group: number }> {
    const besides = provideCompletions(alongside, request, token);
    let answer: ICompletionsFromProviders | undefined;
    let isIncomplete = false;
    let group = 0;
    for (; group < groups.length; group++) {
        answer = await provideCompletions(groups[group].asked, request, token);
        isIncomplete ||= answer.isIncomplete;
        if (answer.items.length > 0 || groups[group].holdsItems || token.isCancellationRequested) break;
    }
    const snippets = await besides;
    const items = [...(answer?.items ?? []), ...snippets.items];
    return {
        items,
        isIncomplete: isIncomplete || snippets.isIncomplete,
        providerOf: new Map([...(answer?.providerOf ?? []), ...snippets.providerOf]),
        group,
    };
}

/**
 * One batch of providers. One request object for all — the host uses it to merge the calls into one RPC; a
 * failing provider yields an empty list.
 */
export async function provideCompletions(
    providers: readonly CompletionItemProvider[],
    request: ICompletionRequest,
    token: ICancellationToken,
): Promise<ICompletionsFromProviders> {
    const results = await Promise.all(
        providers.map((provider) => provider.provideCompletionItems(request, token).catch(() => null)),
    );
    const items: ICoreCompletionItem[] = [];
    const providerOf = new Map<ICoreCompletionItem, CompletionItemProvider>();
    let isIncomplete = false;
    results.forEach((result, index) => {
        if (result === null) return;
        if (result.isIncomplete) isIncomplete = true;
        for (const item of result.items) {
            items.push(item);
            providerOf.set(item, providers[index]);
        }
    });
    return { items, isIncomplete, providerOf };
}
