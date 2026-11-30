import type { TUIElement } from "@tuidom/core/dom/tuiElement";

import { createRange, type IRange } from "../../../../editor/common/core/iRange.ts";
import { isSelectionCollapsed, selectionToRange } from "../../../../editor/common/core/iSelection.ts";
import type {
    CompletionItemProvider,
    ICoreCompletionItem,
} from "../../../../editor/common/languages/iCompletionSource.ts";
import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";
import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { IContextKeyContributor } from "../../../../platform/contextkey/common/contextKeyContributor.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { parseKeybinding } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { KeybindingWeight } from "../../../../platform/keybinding/common/keybindingResolver.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import { EditorServiceDIToken, type IEditorService } from "../../../services/editor/common/editorService.ts";
import { type CompletionService, CompletionServiceDIToken } from "../../suggest/browser/completionService.ts";

import { resolveSnippetCompletion, snippetCompletion } from "./snippetCompletionProvider.ts";
import type { Snippet } from "./snippetsFile.ts";
import { type SnippetsService, SnippetsServiceDIToken } from "./snippetsService.ts";

export const TabCompletionControllerDIToken = token<TabCompletionController>("TabCompletionController");

/** Upstream does not analyze more characters. */
const MAX_PREFIX_LENGTH = 100;

/** Upstream `getNonWhitespacePrefix`: the text left of `character` back to whitespace, at most 100 characters. */
export function nonWhitespacePrefix(line: string, character: number): string {
    const before = line.slice(Math.max(0, character - MAX_PREFIX_LENGTH), character);
    const match = /\S*$/.exec(before);
    return match === null ? "" : match[0];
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

    public updateContextKeys(contextKeys: ContextKeyService, _active: TUIElement | null): void {
        contextKeys.set("hasSnippetCompletions", this.activeSnippets() !== null);
    }

    /** `insertSnippet`. */
    public async performSnippetCompletions(): Promise<void> {
        const active = this.activeSnippets();
        if (active === null) return;
        const { editor, snippets, range } = active;
        const byId = new Map<string, Snippet>();
        const items: ICoreCompletionItem[] = snippets.map((snippet) => {
            const item = snippetCompletion(snippet, range(snippet));
            byId.set(item.id, snippet);
            return item;
        });
        const provider: CompletionItemProvider = {
            triggerCharacters: [],
            provideCompletionItems: (request) =>
                Promise.resolve({
                    items: request.uri === editor.uri.toString() ? items : [],
                    isIncomplete: false,
                }),
            resolveCompletionItem: (id) => resolveSnippetCompletion(byId.get(id)),
        };
        if (items.length === 1) await this.completion.acceptBest(provider);
        else await this.completion.showSimpleSuggestions(provider);
    }

    private activeSnippets(): {
        readonly editor: TextEditorPane;
        readonly snippets: readonly Snippet[];
        readonly range: (snippet: Snippet) => IRange;
    } | null {
        const editor = this.editors.getActiveEditor();
        if (editor === null) return null;
        const mode = this.configuration.get("editor.tabCompletion", { overrideIdentifier: editor.languageId });
        if (mode !== "onlySnippets") return null;

        const { uri, viewState } = editor;
        const selection = viewState.selections[0];
        const all = this.snippets.getSnippetsSync(editor.languageId, uri.scheme === "file" ? uri.fsPath : uri.path);
        const { line, character } = selection.active;
        let snippets: Snippet[];
        let range: (snippet: Snippet) => IRange;
        if (isSelectionCollapsed(selection)) {
            const prefix = nonWhitespacePrefix(viewState.document.getLineContent(line), character);
            snippets = prefix === "" ? [] : all.filter((snippet) => prefix.endsWith(snippet.prefix));
            range = (snippet) => createRange(line, character - snippet.prefix.length, line, character);
        } else {
            const selected = selectionToRange(selection);
            const text =
                selected.start.line === selected.end.line &&
                selected.end.character - selected.start.character <= MAX_PREFIX_LENGTH
                    ? viewState.document.getTextInRange(selected)
                    : "";
            snippets = text === "" ? [] : all.filter((snippet) => snippet.prefix === text);
            range = () => selected;
        }
        return snippets.length === 0 ? null : { editor, snippets, range };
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
