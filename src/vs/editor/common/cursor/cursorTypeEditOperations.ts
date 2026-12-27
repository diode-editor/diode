import { firstNonWhitespaceIndex, getLeadingWhitespace } from "../../../base/common/strings.ts";
import { EditorAutoIndentStrategy } from "../config/editorOptions.ts";
import { createRange, type IRange } from "../core/iRange.ts";
import { Range } from "../core/range.ts";
import { getIndentForEnter } from "../languages/autoIndent.ts";
import { getEnterAction } from "../languages/enterAction.ts";
import { IndentAction, type IResolvedLanguageConfiguration } from "../languages/languageConfiguration.ts";
import {
    type ILanguageConfigurationService,
    ResolvedLanguageConfiguration,
} from "../languages/languageConfigurationRegistry.ts";
import type { ITextModel } from "../model.ts";

export interface IEnterConfiguration {
    readonly autoIndent: EditorAutoIndentStrategy;
    readonly tabSize: number;
    readonly insertSpaces: boolean;
    readonly language: IResolvedLanguageConfiguration;
}

/** Upstream `ReplaceCommandWithOffsetCursorState`: the cursor goes to the end of the text, moved by the deltas. */
export interface IEnterEdit {
    readonly range: IRange;
    readonly text: string;
    readonly cursorLineDelta: number;
    readonly cursorColumnDelta: number;
}

/** Expanding a configuration compiles regexes; it is immutable, so once per object is enough. */
const expandedLanguages = new WeakMap<IResolvedLanguageConfiguration, ResolvedLanguageConfiguration>();

function expandLanguage(language: IResolvedLanguageConfiguration): ResolvedLanguageConfiguration {
    let expanded = expandedLanguages.get(language);
    if (expanded === undefined) {
        expanded = new ResolvedLanguageConfiguration(language);
        expandedLanguages.set(language, expanded);
    }
    return expanded;
}

/** Upstream `EnterOperation._enter`. The model is 1-based, `range` and the result are ours, 0-based. */
export function planEnter(config: IEnterConfiguration, model: ITextModel, range: IRange): IEnterEdit {
    const { autoIndent } = config;
    if (autoIndent === EditorAutoIndentStrategy.None) return replaceWith(range, "\n");

    const startLineNumber = range.start.line + 1;
    // Cursor inside the indent: never carry more than the cursor sits at.
    const indentation = getLeadingWhitespace(model.getLineContent(startLineNumber)).slice(0, range.start.character);
    const keep = replaceWith(range, "\n" + normalizeIndentation(config, indentation));
    if (autoIndent === EditorAutoIndentStrategy.Keep || !model.tokenization.isCheapToTokenize(startLineNumber)) {
        return keep;
    }

    const expanded = expandLanguage(config.language);
    const languages: ILanguageConfigurationService = { getLanguageConfiguration: () => expanded };
    const modelRange = new Range(
        startLineNumber,
        range.start.character + 1,
        range.end.line + 1,
        range.end.character + 1,
    );

    const action = getEnterAction(autoIndent, model, modelRange, languages);
    if (action !== null) {
        const base = action.indentAction === IndentAction.Outdent ? unshiftIndent : normalizeIndentation;
        const outer = base(config, action.indentation);
        if (action.indentAction === IndentAction.IndentOutdent) {
            const inner = normalizeIndentation(config, action.indentation + action.appendText);
            return replaceWith(range, `\n${inner}\n${outer}`, -1, inner.length - outer.length);
        }
        const start = action.indentAction === IndentAction.Outdent ? outer : action.indentation;
        return replaceWith(range, "\n" + normalizeIndentation(config, start + action.appendText));
    }

    const indent = getIndentForEnter(
        autoIndent,
        model,
        modelRange,
        {
            shiftIndent: (text) => shiftIndent(config, text),
            unshiftIndent: (text) => unshiftIndent(config, text),
        },
        languages,
    );
    if (indent === null) return keep;

    const afterEnter = normalizeIndentation(config, indent.afterEnter);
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

type IndentOptions = Pick<IEnterConfiguration, "tabSize" | "insertSpaces">;

/** Visible width of a whitespace-only text. */
function indentWidth(whitespace: string, tabSize: number): number {
    let width = 0;
    for (const char of whitespace) width += char === "\t" ? tabSize - (width % tabSize) : 1;
    return width;
}

function indentOfWidth({ tabSize, insertSpaces }: IndentOptions, width: number): string {
    if (insertSpaces) return " ".repeat(width);
    return "\t".repeat(Math.floor(width / tabSize)) + " ".repeat(width % tabSize);
}

/** Upstream `normalizeIndentation`: the leading whitespace by the indent settings, the rest as is. */
function normalizeIndentation(options: IndentOptions, text: string): string {
    const leading = getLeadingWhitespace(text);
    return indentOfWidth(options, indentWidth(leading, options.tabSize)) + text.slice(leading.length);
}

/** Upstream `ShiftCommand.shiftIndent`: on to the next tab stop. */
function shiftIndent(options: IndentOptions, indentation: string): string {
    const width = indentWidth(indentation, options.tabSize);
    return indentOfWidth(options, width + options.tabSize - (width % options.tabSize));
}

/** Upstream `ShiftCommand.unshiftIndent`: back to the previous tab stop. */
function unshiftIndent(options: IndentOptions, indentation: string): string {
    const width = indentWidth(indentation, options.tabSize);
    return indentOfWidth(options, Math.max(0, width - (width % options.tabSize || options.tabSize)));
}
