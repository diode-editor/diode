import type { QuickInputService } from "../../../browser/parts/quickinput/quickInputService.ts";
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

/** The row the picker accepted; `undefined` — Escape or another picker took over. */
export function pickOne<T extends QuickPickSessionItem>(
    quickInput: Pick<QuickInputService, "createQuickPick">,
    options: {
        readonly placeholder: string;
        readonly items: readonly T[];
        readonly matchOnDetail?: boolean;
        readonly validationMessage?: string;
    },
): Promise<T | undefined> {
    return new Promise((resolve) => {
        const picker = quickInput.createQuickPick<T>({
            onDidChangeValue: () => undefined,
            onDidChangeActive: () => undefined,
            onDidChangeSelection: () => undefined,
            onDidAccept: () => {
                const picked = picker.getState().selectedItems[0] as T | undefined;
                // Deferred close: the rest of this Enter must not reach the editor that regains focus.
                queueMicrotask(() => {
                    // First: the hide that `dispose` brings resolves too.
                    resolve(picked);
                    picker.dispose();
                });
            },
            onDidHide: () => {
                resolve(undefined);
            },
        });
        picker.update({ matchOnDescription: true, ...options });
        picker.show();
    });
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
