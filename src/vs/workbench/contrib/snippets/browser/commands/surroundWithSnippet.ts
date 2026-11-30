import type { CommandAction } from "../../../../../platform/actions/common/commandAction.ts";
import type { ServiceAccessor } from "../../../../../platform/instantiation/common/diContainer.ts";
import type { TextEditorPane } from "../../../../browser/parts/editor/textEditorPane.ts";
import { QuickInputServiceDIToken } from "../../../../browser/parts/quickinput/quickInputService.ts";
import { EditorServiceDIToken } from "../../../../services/editor/common/editorService.ts";
import { pickSnippet } from "../snippetPicker.ts";
import { type Snippet, snippetPathOf } from "../snippetsFile.ts";
import { type SnippetsService, SnippetsServiceDIToken } from "../snippetsService.ts";

import { insertAtSelections, snippetVariableServices } from "./insertSnippet.ts";

export const SURROUND_WITH_SNIPPET_ID = "editor.action.surroundWithSnippet";

/**
 * Upstream `getSurroundableSnippets`: the file language's snippets that take the selection (`$TM_SELECTED_TEXT`,
 * `$SELECTION`), those without a prefix too. Deviations: no file templates (they replace a whole file); the language
 * is the document's, upstream takes the embedded one at the caret.
 */
export async function getSurroundableSnippets(
    snippets: Pick<SnippetsService, "getSnippets">,
    editor: Pick<TextEditorPane, "languageId" | "uri">,
): Promise<Snippet[]> {
    const all = await snippets.getSnippets(editor.languageId, snippetPathOf(editor.uri), {
        includeNoPrefixSnippets: true,
        fileTemplateSnippets: false,
    });
    return all.filter((snippet) => snippet.usesSelection);
}

/**
 * Upstream `SurroundWithSnippetEditorAction`: the picked snippet goes in at every selection, the selection being its
 * `TM_SELECTED_TEXT`. Deviation: with no such snippet the picker opens anyway and says so; upstream does nothing.
 */
async function surroundWithSnippet(accessor: ServiceAccessor): Promise<void> {
    const editor = accessor.get(EditorServiceDIToken).getActiveEditor();
    // The precondition is of the focused editor: an extension may call this with the focus elsewhere.
    if (editor === null || editor.readOnly) return;
    const snippets = await getSurroundableSnippets(accessor.get(SnippetsServiceDIToken), editor);
    const picked = await pickSnippet(accessor.get(QuickInputServiceDIToken), snippets);
    if (picked === undefined) return;
    insertAtSelections(snippetVariableServices(accessor), editor, picked.body);
}

export const surroundWithSnippetAction: CommandAction = {
    id: SURROUND_WITH_SNIPPET_ID,
    title: "Snippets: Surround with Snippet...",
    shortTitle: "Surround with Snippet...",
    // Upstream `precondition: writable && hasNonEmptySelection`.
    enablement: "!editorReadonly && editorHasSelection",
    run: surroundWithSnippet,
};
