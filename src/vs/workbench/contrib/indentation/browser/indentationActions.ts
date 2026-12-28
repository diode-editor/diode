import { reindentLines, reindentSelectedLines } from "../../../../editor/contrib/indentation/browser/indentation.ts";
import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";
import { editWithLanguageConfiguration } from "../../../browser/actions/editWithLanguageConfiguration.ts";

/** Upstream `ReindentLinesAction`: the whole document by the `indentationRules` of the language, nothing without them. */
const reindentLinesAction: CommandAction = {
    id: "editor.action.reindentlines",
    title: "Reindent Lines",
    enablement: "!editorReadonly",
    run: (accessor) => editWithLanguageConfiguration(accessor, reindentLines),
};

/** Upstream `ReindentSelectedLinesAction`. vim runs it for `cc`/`S` with `vim.autoindent`. */
const reindentSelectedLinesAction: CommandAction = {
    id: "editor.action.reindentselectedlines",
    title: "Reindent Selected Lines",
    enablement: "!editorReadonly",
    run: (accessor) => editWithLanguageConfiguration(accessor, reindentSelectedLines),
};

export const INDENTATION_ACTIONS: readonly CommandAction[] = [reindentLinesAction, reindentSelectedLinesAction];
