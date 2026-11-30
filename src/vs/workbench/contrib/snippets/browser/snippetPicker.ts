import type { QuickInputService } from "../../../browser/parts/quickinput/quickInputService.ts";
import type { QuickPickSessionItem } from "../../../browser/parts/quickinput/quickPickSession.ts";

import type { Snippet } from "./snippetsFile.ts";

interface ISnippetPick extends QuickPickSessionItem {
    readonly snippet: Snippet;
}

/**
 * Upstream `pickSnippet`: a group per source, a row per snippet; filtered by the prefix (or the name without one),
 * the name and the description or body. `undefined` — Escape or another picker took over. Deviations: our row is one
 * line, so it shows the name where upstream has the detail line (the description or body) — the detail is still
 * searched; no button hiding a snippet from IntelliSense (there is no `snippets.ignoredSnippets` store).
 */
export function pickSnippet(
    quickInput: Pick<QuickInputService, "createQuickPick">,
    snippets: readonly Snippet[],
): Promise<Snippet | undefined> {
    const items = snippets.map((snippet, i): ISnippetPick => {
        const label = snippet.prefix || snippet.name;
        return {
            label,
            description: label === snippet.name ? undefined : snippet.name,
            detail: snippet.description || snippet.body,
            separatorLabel: i === 0 || snippets[i - 1].source !== snippet.source ? snippet.source : undefined,
            snippet,
        };
    });
    return new Promise((resolve) => {
        const picker = quickInput.createQuickPick<ISnippetPick>({
            onDidChangeValue: () => undefined,
            onDidChangeActive: () => undefined,
            onDidChangeSelection: () => undefined,
            onDidAccept: () => {
                const picked = picker.getState().selectedItems[0] as ISnippetPick | undefined;
                // Deferred close: the rest of this Enter must not reach the editor that regains focus.
                queueMicrotask(() => {
                    // First: the hide that `dispose` brings resolves too.
                    resolve(picked?.snippet);
                    picker.dispose();
                });
            },
            onDidHide: () => {
                resolve(undefined);
            },
        });
        picker.update({
            placeholder: "Select a snippet",
            matchOnDescription: true,
            matchOnDetail: true,
            items,
            validationMessage: items.length === 0 ? "No snippet available" : undefined,
        });
        picker.show();
    });
}
