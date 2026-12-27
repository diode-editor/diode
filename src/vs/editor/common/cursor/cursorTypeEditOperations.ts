import { firstNonWhitespaceIndex, getLeadingWhitespace } from "../../../base/common/strings.ts";
import { EditorAutoIndentStrategy } from "../config/editorOptions.ts";
import { createRange, type IRange } from "../core/iRange.ts";
import { type IIndentOptions, indentOfWidth, indentWidth, normalizeIndentation } from "../core/misc/indentation.ts";
import { getIndentForEnter } from "../languages/autoIndent.ts";
import { getEnterAction } from "../languages/enterAction.ts";
import { IndentAction, type IResolvedLanguageConfiguration } from "../languages/languageConfiguration.ts";
import { singleLanguageService } from "../languages/languageConfigurationRegistry.ts";
import type { ITextModel } from "../model.ts";
import { toBufferRange } from "../model/pieceTreeDocumentBuffer.ts";

export interface IEnterConfiguration extends IIndentOptions {
    readonly autoIndent: EditorAutoIndentStrategy;
    readonly language: IResolvedLanguageConfiguration;
}

/** Upstream `ReplaceCommandWithOffsetCursorState`: the cursor goes to the end of the text, moved by the deltas. */
export interface IEnterEdit {
    readonly range: IRange;
    readonly text: string;
    readonly cursorLineDelta: number;
    readonly cursorColumnDelta: number;
}

/** Upstream `EnterOperation._enter`. The model is 1-based, `range` and the result are ours, 0-based. */
export function planEnter(config: IEnterConfiguration, model: ITextModel, range: IRange): IEnterEdit {
    const { autoIndent } = config;
    if (autoIndent === EditorAutoIndentStrategy.None) return replaceWith(range, "\n");

    const startLineNumber = range.start.line + 1;
    // Cursor inside the indent: never carry more than the cursor sits at.
    const indentation = getLeadingWhitespace(model.getLineContent(startLineNumber)).slice(0, range.start.character);
    const keep = replaceWith(range, "\n" + normalizeIndentation(indentation, config));
    if (autoIndent === EditorAutoIndentStrategy.Keep || !model.tokenization.isCheapToTokenize(startLineNumber)) {
        return keep;
    }

    const languages = singleLanguageService(config.language);
    const modelRange = toBufferRange(range);

    const action = getEnterAction(autoIndent, model, modelRange, languages);
    if (action !== null) {
        if (action.indentAction === IndentAction.IndentOutdent) {
            const outer = normalizeIndentation(action.indentation, config);
            const inner = normalizeIndentation(action.indentation + action.appendText, config);
            return replaceWith(range, `\n${inner}\n${outer}`, -1, inner.length - outer.length);
        }
        const start =
            action.indentAction === IndentAction.Outdent
                ? unshiftIndent(action.indentation, config)
                : action.indentation;
        return replaceWith(range, "\n" + normalizeIndentation(start + action.appendText, config));
    }

    const indent = getIndentForEnter(
        autoIndent,
        model,
        modelRange,
        {
            shiftIndent: (text) => shiftIndent(text, config),
            unshiftIndent: (text) => unshiftIndent(text, config),
        },
        languages,
    );
    if (indent === null) return keep;

    const afterEnter = normalizeIndentation(indent.afterEnter, config);
    const endLine = model.getLineContent(range.end.line + 1);
    const textStart = firstNonWhitespaceIndex(endLine);
    // The rest of the leading whitespace goes away: the new line brings its own.
    const end = textStart === -1 ? endLine.length : Math.max(range.end.character, textStart);
    // A cursor inside the leading whitespace keeps its visible column on the new line.
    let columnDelta = 0;
    if (range.end.character <= textStart) {
        const visibleColumn = indentWidth(endLine.slice(0, range.end.character), config.tabSize);
        const column = config.insertSpaces ? visibleColumn : Math.ceil(visibleColumn / config.tabSize);
        columnDelta = Math.min(column - afterEnter.length, 0);
    }
    return replaceWith(
        createRange(range.start.line, range.start.character, range.end.line, end),
        "\n" + afterEnter,
        0,
        columnDelta,
    );
}

function replaceWith(range: IRange, text: string, cursorLineDelta = 0, cursorColumnDelta = 0): IEnterEdit {
    return { range, text, cursorLineDelta, cursorColumnDelta };
}

/** Upstream `ShiftCommand.shiftIndent`: on to the next tab stop. */
function shiftIndent(indentation: string, options: IIndentOptions): string {
    const width = indentWidth(indentation, options.tabSize);
    return indentOfWidth(width + options.tabSize - (width % options.tabSize), options);
}

/** Upstream `ShiftCommand.unshiftIndent`: back to the previous tab stop. */
function unshiftIndent(indentation: string, options: IIndentOptions): string {
    const width = indentWidth(indentation, options.tabSize);
    return indentOfWidth(Math.max(0, width - (width % options.tabSize || options.tabSize)), options);
}
