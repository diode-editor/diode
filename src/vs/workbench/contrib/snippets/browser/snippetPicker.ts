import type { QuickInputService } from "../../../browser/parts/quickinput/quickInputService.ts";
import { pickOne as pickOneFlow, type QuickPickFlowOptions } from "../../../browser/parts/quickinput/quickPickFlow.ts";
import type { QuickPickSessionItem } from "../../../browser/parts/quickinput/quickPickSession.ts";

import { type Snippet, SnippetSource } from "./snippetsFile.ts";

interface ISnippetPick extends QuickPickSessionItem {
    readonly snippet: Snippet;
}

const SOURCE_LABELS: Readonly<Record<SnippetSource, string | undefined>> = {
    [SnippetSource.User]: "User Snippets",
    [SnippetSource.Workspace]: "Workspace Snippets",
    [SnippetSource.Extension]: undefined,
};

/** {@link pickOneFlow} that also matches the description. */
export function pickOne<T extends QuickPickSessionItem>(
    quickInput: Pick<QuickInputService, "createQuickPick">,
    options: QuickPickFlowOptions<T>,
): Promise<T | undefined> {
    return pickOneFlow(quickInput, { matchOnDescription: true, ...options });
}

/**
 * Upstream `pickSnippet`: a group per source (`User Snippets`, `Workspace Snippets`, an extension's name), a row
 * per snippet; filtered by the prefix (or the name without one), the name and the description or body. `undefined` — Escape or another picker took over. Deviations: our row is one
 * line, so it shows the name where upstream has the detail line (the description or body) — the detail is still
 * searched; no button hiding a snippet from IntelliSense (there is no `snippets.ignoredSnippets` store).
 */
export function pickSnippet(
    quickInput: Pick<QuickInputService, "createQuickPick">,
    snippets: readonly Snippet[],
): Promise<Snippet | undefined> {
    const items = snippets.map((snippet, i): ISnippetPick => {
        const label = snippet.prefix || snippet.name;
        const previous = snippets[i - 1] as Snippet | undefined;
        const startsGroup = previous?.snippetSource !== snippet.snippetSource || previous.source !== snippet.source;
        return {
            label,
            description: label === snippet.name ? undefined : snippet.name,
            detail: snippet.description || snippet.body,
            separatorLabel: startsGroup ? (SOURCE_LABELS[snippet.snippetSource] ?? snippet.source) : undefined,
            snippet,
        };
    });
    return pickOne(quickInput, {
        placeholder: "Select a snippet",
        matchOnDetail: true,
        items,
        validationMessage: items.length === 0 ? "No snippet available" : undefined,
    }).then((picked) => picked?.snippet);
}
