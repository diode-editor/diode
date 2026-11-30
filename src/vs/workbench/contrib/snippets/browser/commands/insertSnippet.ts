import type { IRange } from "../../../../../editor/common/core/iRange.ts";
import { selectionToRange } from "../../../../../editor/common/core/iSelection.ts";
import { LanguageConfigurationServiceDIToken } from "../../../../../editor/common/languages/iLanguageConfigurationService.ts";
import { LanguageServiceDIToken } from "../../../../../editor/common/languages/iLanguageService.ts";
import { SnippetController2 } from "../../../../../editor/contrib/snippet/browser/snippetController2.ts";
import {
    type ISnippetVariableServices,
    withSnippetVariables,
} from "../../../../../editor/contrib/snippet/browser/snippetVariables.ts";
import type { CommandAction } from "../../../../../platform/actions/common/commandAction.ts";
import { ClipboardDIToken } from "../../../../../platform/clipboard/common/iClipboard.ts";
import type { ServiceAccessor } from "../../../../../platform/instantiation/common/diContainer.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import type { TextEditorPane } from "../../../../browser/parts/editor/textEditorPane.ts";
import { QuickInputServiceDIToken } from "../../../../browser/parts/quickinput/quickInputService.ts";
import { EditorServiceDIToken } from "../../../../services/editor/common/editorService.ts";
import { pickSnippet } from "../snippetPicker.ts";
import { snippetPathOf } from "../snippetsFile.ts";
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
async function insertSnippet(accessor: ServiceAccessor, editor: TextEditorPane, arg: unknown): Promise<void> {
    const args = argsFromUser(arg);
    const template = args.snippet ?? (await snippetTemplate(accessor, editor, args));
    if (template === undefined) return;
    insertAtSelections(snippetVariableServices(accessor), editor, template);
}

/**
 * A snippet command's `run`: `run` with the active editor if it takes edits, nothing otherwise. `editorReadonly` is of
 * the focused editor, and an extension may call a command with the focus elsewhere.
 */
export function inWritableEditor(
    run: (accessor: ServiceAccessor, editor: TextEditorPane, ...args: unknown[]) => Promise<void>,
): (accessor: ServiceAccessor, ...args: unknown[]) => Promise<void> {
    return async (accessor, ...args) => {
        const editor = accessor.get(EditorServiceDIToken).getActiveEditor();
        if (editor === null || editor.readOnly) return;
        await run(accessor, editor, ...args);
    };
}

/** What the snippet variables of a command's insert are read from. */
export function snippetVariableServices(accessor: ServiceAccessor): ISnippetVariableServices {
    return {
        clipboard: accessor.get(ClipboardDIToken),
        languageConfigurations: accessor.get(LanguageConfigurationServiceDIToken),
        workspace: accessor.get(IWorkspaceContextServiceDIToken),
    };
}

/** `template` at every selection, merged into a snippet session a caret is in; a selection is `TM_SELECTED_TEXT`. */
export function insertAtSelections(services: ISnippetVariableServices, editor: TextEditorPane, template: string): void {
    withSnippetVariables(services, editor.uri, editor.languageId, template, (variables) => {
        SnippetController2.get(editor).insert(
            editor.viewState.selections.map((selection) => ({ range: selectionToRange(selection), template })),
            { variables },
        );
    });
}

/** `template` in place of `range`, as a snippet session of its own; the range is `TM_SELECTED_TEXT`. */
export function applySnippetAt(
    services: ISnippetVariableServices,
    editor: TextEditorPane,
    range: IRange,
    template: string,
): void {
    withSnippetVariables(services, editor.uri, editor.languageId, template, (variables) => {
        SnippetController2.get(editor).apply([{ range, template }], { variables });
    });
}

/** The body of the snippet `name` names, or of the one picked; by name, any file's snippets are in. */
async function snippetTemplate(
    accessor: ServiceAccessor,
    editor: TextEditorPane,
    { name, langId }: { name?: string; langId?: string },
): Promise<string | undefined> {
    if (langId !== undefined && !accessor.get(LanguageServiceDIToken).getRegisteredLanguageIds().includes(langId)) {
        return undefined;
    }
    const snippets = await accessor
        .get(SnippetsServiceDIToken)
        .getSnippets(langId ?? editor.languageId, name === undefined ? snippetPathOf(editor.uri) : undefined, {
            includeNoPrefixSnippets: true,
        });
    if (name !== undefined) return snippets.find((snippet) => snippet.name === name)?.body;
    return (await pickSnippet(accessor.get(QuickInputServiceDIToken), snippets))?.body;
}

const insertSnippetAction: CommandAction = {
    id: "editor.action.insertSnippet",
    title: "Snippets: Insert Snippet",
    shortTitle: "Insert Snippet",
    // Upstream `precondition: EditorContextKeys.writable`.
    enablement: "!editorReadonly",
    run: inWritableEditor(insertSnippet),
};

export const SNIPPETS_ACTIONS: readonly CommandAction[] = [insertSnippetAction];
