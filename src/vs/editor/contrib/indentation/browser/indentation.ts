import type { IRange } from "../../../common/core/iRange.ts";
import type { ITextEdit } from "../../../common/core/iTextEdit.ts";
import type { IResolvedLanguageConfiguration } from "../../../common/languages/languageConfiguration.ts";
import type { IUndoElement } from "../../../common/model/iUndoElement.ts";
import type { EditorViewState } from "../../../common/viewModel/editorViewState.ts";
import { selectionLineBlock } from "../../../common/viewModel/lineOperations.ts";
import { getAutoIndentOnPasteEdits, getReindentEditOperations } from "../common/indentation.ts";

/** Upstream `ReindentLinesAction`. */
export function reindentLines(
    viewState: EditorViewState,
    language: IResolvedLanguageConfiguration,
): IUndoElement | undefined {
    const lastLine = viewState.document.lineCount - 1;
    return viewState.applyEdits(
        getReindentEditOperations(viewState.textModel, language, viewState, 0, lastLine),
        // Stryker disable next-line StringLiteral: the undo step's label is shown nowhere
        "reindentLines",
    );
}

/**
 * Upstream `ReindentSelectedLinesAction`: the lines of each selection take the indentation from the line above it.
 * Deviation: a line that two selections touch follows the upper one, upstream throws on the overlapping edits.
 */
export function reindentSelectedLines(
    viewState: EditorViewState,
    language: IResolvedLanguageConfiguration,
): IUndoElement | undefined {
    const edits: ITextEdit[] = [];
    let lastMoved = -1;
    for (const selection of viewState.selections) {
        const { startLine, endLine } = selectionLineBlock(selection);
        const base = Math.max(0, startLine - 1);
        const moves = getReindentEditOperations(viewState.textModel, language, viewState, base, endLine);
        edits.push(...moves.filter((edit) => edit.range.start.line > lastMoved));
        lastMoved = endLine;
    }
    // Stryker disable next-line StringLiteral: the undo step's label is shown nowhere
    return viewState.applyEdits(edits, "reindentSelectedLines");
}

/** Upstream `AutoIndentOnPaste`, after the paste of `range`; its edit is an undo step of its own. */
export function autoIndentOnPaste(viewState: EditorViewState, range: IRange): IUndoElement | undefined {
    if (!viewState.autoIndentOnPaste || viewState.selections.length > 1) return undefined;
    const language = viewState.languageConfigurationSource?.();
    if (language === undefined) return undefined;
    const edits = getAutoIndentOnPasteEdits(
        viewState.textModel,
        viewState.typeConfiguration(language),
        range,
        viewState.autoIndentOnPasteWithinString,
    );
    // Stryker disable next-line StringLiteral: the undo step's label is shown nowhere
    return viewState.applyEdits(edits, "autoIndentOnPaste");
}
