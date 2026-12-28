import { firstNonWhitespaceIndex, getLeadingWhitespace } from "../../../base/common/strings.ts";
import { EditorAutoIndentStrategy } from "../config/editorOptions.ts";
import { createRange, type IRange } from "../core/iRange.ts";
import { type IIndentOptions, indentOfWidth, indentWidth, normalizeIndentation } from "../core/misc/indentation.ts";
import { getIndentActionForType, getIndentForEnter, type IIndentConverter } from "../languages/autoIndent.ts";
import { getEnterAction } from "../languages/enterAction.ts";
import { IndentAction, type IResolvedLanguageConfiguration } from "../languages/languageConfiguration.ts";
import { singleLanguageService } from "../languages/languageConfigurationRegistry.ts";
import { createScopedLineTokens, ignoreBracketsInToken } from "../languages/supports.ts";
import { BracketsUtils, type RichEditBracket } from "../languages/supports/richEditBrackets.ts";
import type { ITextModel } from "../model.ts";
import { toBufferRange } from "../model/pieceTreeDocumentBuffer.ts";

export interface ITypeConfiguration extends IIndentOptions {
    readonly autoIndent: EditorAutoIndentStrategy;
    readonly language: IResolvedLanguageConfiguration;
}

/** Upstream `ReplaceCommandWithOffsetCursorState`: the cursor goes to the end of the text, moved by the deltas. */
export interface ICursorEdit {
    readonly range: IRange;
    readonly text: string;
    readonly cursorLineDelta: number;
    readonly cursorColumnDelta: number;
}

/** Upstream `EnterOperation._enter`. The model is 1-based, `range` and the result are ours, 0-based. */
export function planEnter(config: ITypeConfiguration, model: ITextModel, range: IRange): ICursorEdit {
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

    const indent = getIndentForEnter(autoIndent, model, modelRange, indentConverter(config), languages);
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

/**
 * Upstream `AutoIndentOperation`: what the typed `ch` makes of the line moves it to another indentation. `null` when
 * the indentation of any range stays: then the character is typed the ordinary way at all of them. `close` is the
 * closing half of an auto-closed pair, the cursor stays before it.
 */
export function planTypeWithAutoIndent(
    config: ITypeConfiguration,
    model: ITextModel,
    ranges: readonly IRange[],
    ch: string,
    close: string,
): ICursorEdit[] | null {
    const { autoIndent, language } = config;
    const openByEnd = new Map([[ch, language.autoClosingPairs.filter((pair) => pair.open.endsWith(ch))]]);
    const edits: ICursorEdit[] = [];
    for (const range of ranges) {
        if (!model.tokenization.isCheapToTokenize(range.end.line + 1)) return null;
        const indentation = getIndentActionForType(
            { autoIndent, autoClosingPairs: { autoClosingPairsOpenByEnd: openByEnd } },
            model,
            toBufferRange(range),
            ch,
            indentConverter(config),
            singleLanguageService(language),
        );
        const beforeRange = model.getLineContent(range.start.line + 1).slice(0, range.start.character);
        const current = getLeadingWhitespace(beforeRange);
        if (indentation === null || indentation === normalizeIndentation(current, config)) return null;
        edits.push(
            replaceWith(
                createRange(range.start.line, 0, range.end.line, range.end.character),
                normalizeIndentation(indentation, config) + beforeRange.slice(current.length) + ch + close,
                0,
                -close.length,
            ),
        );
    }
    return edits;
}

/** At most this long to look for the opening bracket, as upstream. */
const MATCH_BRACKET_TIMEOUT_MS = 500;

/**
 * Upstream `InterceptorElectricCharOperation`: `ch` completes a closing bracket with only whitespace before it, the
 * line takes the indentation of the line with the opening one, whatever `editor.autoIndent` is. `null`: the character
 * is typed the ordinary way. A selection does not come here: the character replaces it or surrounds it.
 */
export function planTypeElectricChar(
    config: ITypeConfiguration,
    model: ITextModel,
    ranges: readonly IRange[],
    ch: string,
): ICursorEdit[] | null {
    const languages = singleLanguageService(config.language);
    const { brackets, electricCharacter, electricChars } = languages.getLanguageConfiguration(model.getLanguageId());
    // Several cursors typing brackets would interfere with the matching.
    if (!electricChars.has(ch) || ranges.length !== 1) return null;
    const { line, character } = ranges[0].start;
    const lineNumber = line + 1;
    if (!model.tokenization.isCheapToTokenize(lineNumber)) return null;

    model.tokenization.forceTokenization(lineNumber);
    const tokens = createScopedLineTokens(model.tokenization.getLineTokens(lineNumber), character);
    const action = electricCharacter.onElectricCharacter(ch, tokens, character + 1);
    if (action === null) return null;
    const openLineNumber = findOpenBracketAbove(model, brackets.textIsBracket[action.matchOpenBracket], lineNumber);
    if (openLineNumber === null) return null;

    const indentation = normalizeIndentation(getLeadingWhitespace(model.getLineContent(openLineNumber)), config);
    const beforeCursor = model.getLineContent(lineNumber).slice(0, character);
    const typed = beforeCursor.slice(getLeadingWhitespace(beforeCursor).length) + ch;
    return [replaceWith(createRange(line, 0, line, character), indentation + typed)];
}

/**
 * The line above `lineNumber` with the bracket that a closing one, first on `lineNumber`, pairs with. Upstream
 * `BracketPairsTextModelPart._findMatchingBracketUp`: brackets in strings, comments and regexes do not count.
 */
function findOpenBracketAbove(model: ITextModel, bracket: RichEditBracket, lineNumber: number): number | null {
    const deadline = Date.now() + MATCH_BRACKET_TIMEOUT_MS;
    let depth = 1;
    for (let above = lineNumber - 1; above >= 1 && Date.now() <= deadline; above--) {
        const text = model.getLineContent(above);
        const tokens = model.tokenization.getLineTokens(above);
        let end = text.length;
        for (;;) {
            const found = BracketsUtils.findPrevBracketInRange(bracket.reversedRegex, above, text, 0, end);
            if (found === null) break;
            end = found.startColumn - 1;
            if (ignoreBracketsInToken(tokens.getStandardTokenType(tokens.findTokenIndexAtOffset(end)))) continue;
            const foundText = text.slice(end, found.endColumn - 1).toLowerCase();
            if (bracket.isOpen(foundText)) depth--;
            else if (bracket.isClose(foundText)) depth++;
            if (depth === 0) return above;
        }
    }
    return null;
}

function indentConverter(options: IIndentOptions): IIndentConverter {
    return {
        shiftIndent: (text) => shiftIndent(text, options),
        unshiftIndent: (text) => unshiftIndent(text, options),
    };
}

function replaceWith(range: IRange, text: string, cursorLineDelta = 0, cursorColumnDelta = 0): ICursorEdit {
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
