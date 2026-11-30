import { assertReturnsDefined } from "../../../../base/common/assert.ts";
import { positionsEqual } from "../../../../editor/common/core/iPosition.ts";
import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";
import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import { parseKeybinding } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { KeybindingWeight } from "../../../../platform/keybinding/common/keybindingResolver.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";

import { CompletionServiceDIToken } from "./completionService.ts";

/** upstream: EditorContrib + 90 — stronger than the editor, find and inline ghost text. */
const SUGGEST_WEIGHT = KeybindingWeight.EditorContrib + 90;

export const triggerSuggestAction: CommandAction = {
    id: "editor.action.triggerSuggest",
    weight: SUGGEST_WEIGHT,
    title: "Trigger Suggest",
    keybinding: parseKeybinding("ctrl+space"),
    when: "textInputFocus",
    run(accessor) {
        return accessor.get(CompletionServiceDIToken).trigger();
    },
};

export const selectNextSuggestionAction: CommandAction = {
    id: "selectNextSuggestion",
    weight: SUGGEST_WEIGHT,
    title: "Suggest: Select Next",
    keybinding: parseKeybinding("down"),
    when: "suggestWidgetVisible",
    run(accessor) {
        accessor.get(CompletionServiceDIToken).selectNext();
    },
};

export const selectPrevSuggestionAction: CommandAction = {
    id: "selectPrevSuggestion",
    weight: SUGGEST_WEIGHT,
    title: "Suggest: Select Previous",
    keybinding: parseKeybinding("up"),
    when: "suggestWidgetVisible",
    run(accessor) {
        accessor.get(CompletionServiceDIToken).selectPrevious();
    },
};

export const selectNextPageSuggestionAction: CommandAction = {
    id: "selectNextPageSuggestion",
    weight: SUGGEST_WEIGHT,
    title: "Suggest: Select Next Page",
    keybinding: parseKeybinding("pagedown"),
    when: "suggestWidgetVisible",
    run(accessor) {
        accessor.get(CompletionServiceDIToken).selectNextPage();
    },
};

export const selectPrevPageSuggestionAction: CommandAction = {
    id: "selectPrevPageSuggestion",
    weight: SUGGEST_WEIGHT,
    title: "Suggest: Select Previous Page",
    keybinding: parseKeybinding("pageup"),
    when: "suggestWidgetVisible",
    run(accessor) {
        accessor.get(CompletionServiceDIToken).selectPreviousPage();
    },
};

export const acceptSelectedSuggestionAction: CommandAction = {
    id: "acceptSelectedSuggestion",
    weight: SUGGEST_WEIGHT,
    title: "Suggest: Accept Selected",
    keybinding: parseKeybinding("enter"),
    keybindings: [parseKeybinding("tab")],
    when: "suggestWidgetVisible",
    run(accessor) {
        accessor.get(CompletionServiceDIToken).acceptSelected();
    },
};

/** Upstream: the other `editor.suggest.insertMode` — Insert when it is `replace`, Replace when it is `insert`. */
export const acceptAlternativeSelectedSuggestionAction: CommandAction = {
    id: "acceptAlternativeSelectedSuggestion",
    weight: SUGGEST_WEIGHT,
    title: "Suggest: Accept Selected Alternative",
    keybinding: parseKeybinding("shift+enter"),
    keybindings: [parseKeybinding("shift+tab")],
    when: "suggestWidgetVisible",
    run(accessor) {
        accessor.get(CompletionServiceDIToken).acceptSelected(true);
    },
};

/**
 * The same Ctrl+Space as triggerSuggest — on purpose, like VS Code: `when: suggestWidgetVisible`
 * and a higher weight make it win while the popup is open.
 */
export const toggleSuggestionDetailsAction: CommandAction = {
    id: "toggleSuggestionDetails",
    weight: SUGGEST_WEIGHT + 1,
    title: "Suggest: Toggle Details",
    keybinding: parseKeybinding("ctrl+space"),
    when: "suggestWidgetVisible",
    run(accessor) {
        accessor.get(CompletionServiceDIToken).toggleDetails();
    },
};

export const hideSuggestWidgetAction: CommandAction = {
    id: "hideSuggestWidget",
    weight: SUGGEST_WEIGHT,
    title: "Suggest: Close",
    keybinding: parseKeybinding("escape"),
    when: "suggestWidgetVisible",
    run(accessor) {
        accessor.get(CompletionServiceDIToken).hide();
    },
};

/**
 * Upstream tab completion (`editor.tabCompletion: on`): Tab at the end of a word with the popup closed inserts the best
 * suggestion without showing the popup; with none, or one already typed out, Tab does what it would without this.
 * Upstream's `insertNextSuggestion`/`insertPrevSuggestion` (Tab again cycles the alternatives) are not here.
 */
export const insertBestCompletionAction: CommandAction = {
    id: "insertBestCompletion",
    weight: SUGGEST_WEIGHT,
    title: "Insert Best Completion",
    keybinding: parseKeybinding("tab"),
    // `atEndOfWord` holds only with the setting `on` (for the document's language): upstream's
    // `config.editor.tabCompletion == 'on'` would miss a language override.
    enablement: "textInputFocus && atEndOfWord && !suggestWidgetVisible && !inSnippetMode",
    menus: [{ menuId: MenuId.CommandPalette, when: "false" }],
    async run(accessor) {
        // `atEndOfWord` holds only while an editor has focus.
        const editor = assertReturnsDefined(accessor.get(EditorServiceDIToken).getActiveEditor());
        const before = editor.viewState.selections[0].active;
        if (await accessor.get(CompletionServiceDIToken).acceptBest()) return;
        // Upstream's fallback: only if the caret has not moved while the providers were asked.
        if (positionsEqual(before, editor.viewState.selections[0].active)) {
            accessor.get(CommandRegistryDIToken).execute("tab");
        }
    },
};

export const SUGGEST_ACTIONS: readonly CommandAction[] = [
    insertBestCompletionAction,
    triggerSuggestAction,
    selectNextSuggestionAction,
    selectPrevSuggestionAction,
    selectNextPageSuggestionAction,
    selectPrevPageSuggestionAction,
    acceptSelectedSuggestionAction,
    acceptAlternativeSelectedSuggestionAction,
    hideSuggestWidgetAction,
    toggleSuggestionDetailsAction,
];
