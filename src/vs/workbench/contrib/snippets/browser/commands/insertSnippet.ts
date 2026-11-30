import { selectionToRange } from "../../../../../editor/common/core/iSelection.ts";
import { LanguageConfigurationServiceDIToken } from "../../../../../editor/common/languages/iLanguageConfigurationService.ts";
import { LanguageServiceDIToken } from "../../../../../editor/common/languages/iLanguageService.ts";
import { SnippetController2 } from "../../../../../editor/contrib/snippet/browser/snippetController2.ts";
import { withSnippetVariables } from "../../../../../editor/contrib/snippet/browser/snippetVariables.ts";
import type { CommandAction } from "../../../../../platform/actions/common/commandAction.ts";
import { ClipboardDIToken } from "../../../../../platform/clipboard/common/iClipboard.ts";
import type { ServiceAccessor } from "../../../../../platform/instantiation/common/diContainer.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { QuickInputServiceDIToken } from "../../../../browser/parts/quickinput/quickInputService.ts";
import { EditorServiceDIToken } from "../../../../services/editor/common/editorService.ts";
import { pickSnippet } from "../snippetPicker.ts";
import { SnippetsServiceDIToken } from "../snippetsService.ts";

/** Upstream `Args.fromUser`: a field of the wrong type is no field, and an empty one is none either (upstream tests truthiness). */
function argsFromUser(arg: unknown): { snippet?: string; name?: string; langId?: string } {
    if (typeof arg !== "object" || arg === null) return {};
    const { snippet, name, langId } = arg as Record<string, unknown>;
    const text = (value: unknown): string | undefined =>
        typeof value === "string" && value !== "" ? value : undefined;
    return { snippet: text(snippet), name: text(name), langId: text(langId) };
}

/**
 * Upstream `InsertSnippetAction`: an inline `snippet`, else the snippet called `name` of `langId` (the file's language
 * without it), else one picked from the file's language. It goes in at every caret, merged into a snippet session the
 * caret is in. Deviation: the file's language is the document's; upstream takes the embedded one at the caret.
 */
async function insertSnippet(accessor: ServiceAccessor, arg: unknown): Promise<void> {
    const editor = accessor.get(EditorServiceDIToken).getActiveEditor();
    // The palette has the focus when it runs the command: `editorReadonly` is false there.
    if (editor === null || editor.readOnly) return;
    const { snippet, name, langId } = argsFromUser(arg);
    let template = snippet;
    if (template === undefined) {
        if (langId !== undefined && !accessor.get(LanguageServiceDIToken).getRegisteredLanguageIds().includes(langId))
            return;
        const languageId = langId ?? editor.languageId;
        const snippets = accessor.get(SnippetsServiceDIToken);
        if (name !== undefined) {
            const all = await snippets.getSnippets(languageId, undefined, { includeNoPrefixSnippets: true });
            template = all.find((candidate) => candidate.name === name)?.body;
        } else {
            const { uri } = editor;
            const path = uri.scheme === "file" ? uri.fsPath : uri.path;
            const all = await snippets.getSnippets(languageId, path, { includeNoPrefixSnippets: true });
            template = (await pickSnippet(accessor.get(QuickInputServiceDIToken), all))?.body;
        }
    }
    if (template === undefined) return;
    const body = template;
    const services = {
        clipboard: accessor.get(ClipboardDIToken),
        languageConfigurations: accessor.get(LanguageConfigurationServiceDIToken),
        workspace: accessor.get(IWorkspaceContextServiceDIToken),
    };
    withSnippetVariables(services, editor.uri, editor.languageId, body, (variables) => {
        SnippetController2.get(editor).insert(
            editor.viewState.selections.map((selection) => ({ range: selectionToRange(selection), template: body })),
            { variables },
        );
    });
}

export const insertSnippetAction: CommandAction = {
    id: "editor.action.insertSnippet",
    title: "Snippets: Insert Snippet",
    shortTitle: "Insert Snippet",
    // Upstream `precondition: EditorContextKeys.writable`.
    enablement: "!editorReadonly",
    run(accessor, arg) {
        return insertSnippet(accessor, arg);
    },
};
