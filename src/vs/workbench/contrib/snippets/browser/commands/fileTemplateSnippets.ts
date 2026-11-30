import { createRange } from "../../../../../editor/common/core/iRange.ts";
import {
    type ILanguageService,
    LanguageServiceDIToken,
} from "../../../../../editor/common/languages/iLanguageService.ts";
import type { CommandAction } from "../../../../../platform/actions/common/commandAction.ts";
import type { ServiceAccessor } from "../../../../../platform/instantiation/common/diContainer.ts";
import { QuickInputServiceDIToken } from "../../../../browser/parts/quickinput/quickInputService.ts";
import type { QuickPickSessionItem } from "../../../../browser/parts/quickinput/quickPickSession.ts";
import { EditorServiceDIToken } from "../../../../services/editor/common/editorService.ts";
import { pickOne } from "../snippetPicker.ts";
import { type Snippet, snippetPathOf } from "../snippetsFile.ts";
import { compare, SnippetsServiceDIToken } from "../snippetsService.ts";

import { applySnippetAt, snippetVariableServices } from "./insertSnippet.ts";

export const FILL_FILE_WITH_SNIPPET_ID = "workbench.action.populateFileFromSnippet";

interface ITemplatePick extends QuickPickSessionItem {
    readonly langId: string;
    readonly snippet: Snippet;
}

/**
 * Upstream `ApplyFileSnippetAction._pick`: a row per template and language it names, a group per language by its id
 * (a template without one in a group of its own, first).
 */
function templatePicks(languages: ILanguageService, snippets: readonly Snippet[]): ITemplatePick[] {
    const all = snippets.flatMap((snippet) =>
        snippet.scopes.length === 0 ? [{ langId: "", snippet }] : snippet.scopes.map((langId) => ({ langId, snippet })),
    );
    // Stable: within a language the service's order stays.
    all.sort((a, b) => compare(a.langId, b.langId));
    return all.map(({ langId, snippet }, i) => {
        const label = snippet.prefix || snippet.name;
        return {
            label,
            description: label === snippet.name ? undefined : snippet.name,
            detail: snippet.description,
            separatorLabel:
                all[i - 1]?.langId === langId ? undefined : (languages.getLanguageDisplayName(langId) ?? langId),
            langId,
            snippet,
        };
    });
}

/**
 * Upstream `ApplyFileSnippetAction`: a template of any language, picked, replaces the file's text; the file takes the
 * template's language first, so that its comment variables resolve in it. Deviations: with no template the picker
 * opens anyway and says so (upstream does nothing); a template without a language keeps the file's (upstream sets
 * plain text); a read-only editor is left alone.
 */
async function fillFileWithSnippet(accessor: ServiceAccessor): Promise<void> {
    const editor = accessor.get(EditorServiceDIToken).getActiveEditor();
    if (editor === null || editor.readOnly) return;
    const snippets = await accessor.get(SnippetsServiceDIToken).getSnippets(undefined, snippetPathOf(editor.uri), {
        includeNoPrefixSnippets: true,
        fileTemplateSnippets: true,
    });
    const items = templatePicks(accessor.get(LanguageServiceDIToken), snippets);
    const picked = await pickOne(accessor.get(QuickInputServiceDIToken), {
        placeholder: "Select a snippet",
        matchOnDetail: true,
        items,
        validationMessage: items.length === 0 ? "No snippet available" : undefined,
    });
    if (picked === undefined) return;
    if (picked.langId !== "") editor.setLanguage(picked.langId);
    // Upstream applies the template as a snippet edit of the full range.
    const { document } = editor.model;
    const lastLine = document.lineCount - 1;
    const range = createRange(0, 0, lastLine, document.getLineLength(lastLine));
    applySnippetAt(snippetVariableServices(accessor), editor, range, picked.snippet.body);
}

export const fillFileWithSnippetAction: CommandAction = {
    id: FILL_FILE_WITH_SNIPPET_ID,
    title: "Snippets: Fill File with Snippet",
    shortTitle: "Fill File with Snippet",
    run: fillFileWithSnippet,
};
