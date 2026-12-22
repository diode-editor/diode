import type { TUIElement } from "@tuidom/core/dom/tuiElement";

import { EditorElement } from "../../../../editor/browser/editorElement.ts";
import { createRange, type IRange } from "../../../../editor/common/core/iRange.ts";
import { isSelectionCollapsed, selectionToRange } from "../../../../editor/common/core/iSelection.ts";
import type {
    CompletionItemProvider,
    ICoreCompletionItem,
} from "../../../../editor/common/languages/iCompletionSource.ts";
import { textResourceOverrides } from "../../../../editor/common/services/textResourceOverrides.ts";
import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";
import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { IContextKeyContributor } from "../../../../platform/contextkey/common/contextKeyContributor.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { parseKeybinding } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { KeybindingWeight } from "../../../../platform/keybinding/common/keybindingResolver.ts";
import { EditorServiceDIToken, type IEditorService } from "../../../services/editor/common/editorService.ts";
import { type CompletionService, CompletionServiceDIToken } from "../../suggest/browser/completionService.ts";

import { resolveSnippetCompletion, snippetCompletion } from "./snippetCompletionProvider.ts";
import { type Snippet, snippetPathOf } from "./snippetsFile.ts";
import { type SnippetsService, SnippetsServiceDIToken } from "./snippetsService.ts";

export const TabCompletionControllerDIToken = token<TabCompletionController>("TabCompletionController");

/** Upstream does not analyze more characters. */
const MAX_PREFIX_LENGTH = 100;

/**
 * Upstream `getNonWhitespacePrefix`: the text left of `character` back to whitespace; a longer run than 100 characters
 * is not looked at (upstream also takes a run of exactly 100 after other text as none).
 */
export function nonWhitespacePrefix(line: string, character: number): string {
    const before = line.slice(0, character);
    const run = before.slice(before.search(/\S*$/));
    return run.length <= MAX_PREFIX_LENGTH ? run : "";
}

/**
 * Upstream `TabCompletionController` (`editor.tabCompletion: onlySnippets`): the snippets whose prefix ends the text
 * left of the caret (back to whitespace), or equals a selection of one line, light up `hasSnippetCompletions`; Tab
 * inserts the only one, or shows the popup with just them. The key is pulled on every key, as all keys here are.
 */
export class TabCompletionController implements IContextKeyContributor {
    public static dependencies = [
        SnippetsServiceDIToken,
        EditorServiceDIToken,
        CompletionServiceDIToken,
        IConfigurationServiceDIToken,
    ] as const;

    public constructor(
        private readonly snippets: SnippetsService,
        private readonly editors: IEditorService,
        private readonly completion: CompletionService,
        private readonly configuration: IConfigurationService,
    ) {}

    public updateContextKeys(contextKeys: ContextKeyService, active: TUIElement | null): void {
        contextKeys.set("hasSnippetCompletions", active instanceof EditorElement && this.activeSnippets().length > 0);
    }

    /** `insertSnippet`. */
    public async performSnippetCompletions(): Promise<void> {
        const active = this.activeSnippets();
        const byId = new Map<string, Snippet>();
        const items = active.map(({ snippet, range }) => {
            const item = snippetCompletion(snippet, range);
            byId.set(item.id, snippet);
            return item;
        });
        const provider: CompletionItemProvider = {
            // Stryker disable next-line ArrayDeclaration: only this request asks the provider, never a typed character
            triggerCharacters: [],
            provideCompletionItems: () => Promise.resolve({ items, isIncomplete: false }),
            resolveCompletionItem: (id) => resolveSnippetCompletion(byId.get(id)),
        };
        if (items.length === 1) await this.completion.acceptBest(provider);
        else await this.completion.showSimpleSuggestions(provider);
    }

    /** Each snippet with the range it replaces. A snippet's prefix is never empty: `getSnippetsSync` drops those. */
    private activeSnippets(): { readonly snippet: Snippet; readonly range: IRange }[] {
        const editor = this.editors.getActiveEditor();
        if (editor === null) return [];
        const mode = this.configuration.get("editor.tabCompletion", textResourceOverrides(editor));
        if (mode !== "onlySnippets") return [];

        const { viewState } = editor;
        const selection = viewState.selections[0];
        const all = (): Snippet[] => this.snippets.getSnippetsSync(editor.languageId, snippetPathOf(editor.uri));
        if (isSelectionCollapsed(selection)) {
            const { line, character } = selection.active;
            const prefix = nonWhitespacePrefix(viewState.document.getLineContent(line), character);
            // Asked on every key: after whitespace no snippet is looked at.
            // Stryker disable next-line ConditionalExpression,StringLiteral: performance only — an empty prefix ends with no snippet's prefix
            if (prefix === "") return [];
            return all()
                .filter((snippet) => prefix.endsWith(snippet.prefix))
                .map((snippet) => ({
                    snippet,
                    range: createRange(line, character - snippet.prefix.length, line, character),
                }));
        }
        const range = selectionToRange(selection);
        if (range.start.line !== range.end.line || range.end.character - range.start.character > MAX_PREFIX_LENGTH) {
            return [];
        }
        const selected = viewState.document.getTextInRange(range);
        return all()
            .filter((snippet) => snippet.prefix === selected)
            .map((snippet) => ({ snippet, range }));
    }
}

/**
 * Upstream `insertSnippet` on Tab: above Tab's indent, below the suggest widget, inline suggestions and a snippet
 * session's tab stops. Upstream's `!tabMovesFocus` is left out: Tab never moves focus out of an editor here.
 */
export const insertSnippetAction: CommandAction = {
    id: "insertSnippet",
    title: "Insert Snippet",
    weight: KeybindingWeight.EditorContrib,
    keybinding: parseKeybinding("tab"),
    when: "editorTextFocus && !inSnippetMode",
    enablement: "hasSnippetCompletions",
    menus: [{ menuId: MenuId.CommandPalette, when: "false" }],
    run(accessor) {
        return accessor.get(TabCompletionControllerDIToken).performSnippetCompletions();
    },
};
