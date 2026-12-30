import { getLeadingWhitespace } from "../../../../base/common/strings.ts";
import type { IPosition } from "../../../common/core/iPosition.ts";
import { createRange, type IRange } from "../../../common/core/iRange.ts";
import { createTextEdit, type ITextEdit } from "../../../common/core/iTextEdit.ts";
import {
    type IIndentOptions,
    indentOfWidth,
    indentWidth,
    normalizeIndentation,
    shiftIndent,
    unshiftIndent,
} from "../../../common/core/misc/indentation.ts";
import { indentConverter, type ITypeConfiguration } from "../../../common/cursor/cursorTypeEditOperations.ts";
import { StandardTokenType } from "../../../common/encodedTokenAttributes.ts";
import { getGoodIndentForLine, getIndentMetadata, type IVirtualModel } from "../../../common/languages/autoIndent.ts";
import type { IResolvedLanguageConfiguration } from "../../../common/languages/languageConfiguration.ts";
import { singleLanguageService } from "../../../common/languages/languageConfigurationRegistry.ts";
import { ProcessedIndentRulesSupport } from "../../../common/languages/supports/indentationLineProcessor.ts";
import { IndentConsts } from "../../../common/languages/supports/indentRules.ts";
import type { ITextModel } from "../../../common/model.ts";

/**
 * Upstream `getReindentEditOperations`: the first line that counts keeps its indentation, the lines after it take
 * theirs from it by the `indentationRules`. The model is 1-based, the lines (both inclusive) and the edits are ours,
 * 0-based. Deviation: the lines are tokenized up front, upstream may take a line inside a string for code until the
 * background tokenization reaches it.
 */
export function getReindentEditOperations(
    model: ITextModel,
    language: IResolvedLanguageConfiguration,
    options: IIndentOptions,
    startLine: number,
    endLine: number,
): ITextEdit[] {
    const languages = singleLanguageService(language);
    const { indentRulesSupport } = languages.getLanguageConfiguration(model.getLanguageId());
    if (indentRulesSupport === null) return [];

    const rules = new ProcessedIndentRulesSupport(model, indentRulesSupport, languages);
    const endLineNumber = endLine + 1;
    let baseLineNumber = startLine + 1;
    while (baseLineNumber < endLineNumber && rules.shouldIgnore(baseLineNumber)) baseLineNumber++;
    model.tokenization.forceTokenization(endLineNumber);

    let blockIndent = getLeadingWhitespace(model.getLineContent(baseLineNumber));
    // Differs from `blockIndent` only right after a line matching `indentNextLinePattern`.
    let nextLineIndent = blockIndent;
    if (rules.shouldIncrease(baseLineNumber)) {
        blockIndent = shiftIndent(blockIndent, options);
        nextLineIndent = blockIndent;
    } else if (rules.shouldIndentNextLine(baseLineNumber)) {
        nextLineIndent = shiftIndent(nextLineIndent, options);
    }

    const edits: ITextEdit[] = [];
    for (let lineNumber = baseLineNumber + 1; lineNumber <= endLineNumber; lineNumber++) {
        // The leading whitespace of a line that starts inside a string is a part of the string.
        if (model.tokenization.getLineTokens(lineNumber).getStandardTokenType(0) === StandardTokenType.String) continue;

        const current = getLeadingWhitespace(model.getLineContent(lineNumber));
        const inherited = nextLineIndent;
        if (rules.shouldDecrease(lineNumber, inherited)) {
            nextLineIndent = unshiftIndent(nextLineIndent, options);
            blockIndent = unshiftIndent(blockIndent, options);
        }
        if (current !== nextLineIndent) {
            const range = createRange(lineNumber - 1, 0, lineNumber - 1, current.length);
            edits.push(createTextEdit(range, normalizeIndentation(nextLineIndent, options)));
        }

        // A line matching `unIndentedLinePattern` is moved too, but does not affect the lines below.
        if (rules.shouldIgnore(lineNumber)) continue;
        if (rules.shouldIncrease(lineNumber, inherited)) {
            blockIndent = shiftIndent(blockIndent, options);
            nextLineIndent = blockIndent;
        } else if (rules.shouldIndentNextLine(lineNumber, inherited)) {
            nextLineIndent = shiftIndent(nextLineIndent, options);
        } else {
            nextLineIndent = blockIndent;
        }
    }
    return edits;
}

/**
 * Upstream `AutoIndentOnPaste.trigger`: the first line of the pasted `range` takes the indentation of its place by the
 * `indentationRules`, the lines after it move together, by as much as the first non-blank one of them has to. The model
 * is 1-based, the range and the edits are ours, 0-based. Deviation: the second line
 * is judged by exact tokens, upstream may take a bracket in a string for code until the background tokenization.
 */
export function getAutoIndentOnPasteEdits(
    model: ITextModel,
    config: ITypeConfiguration,
    range: IRange,
    withinString: boolean,
): ITextEdit[] {
    const { tabSize } = config;
    const firstLine = range.start.line + 1;
    const lastLine = range.end.line + 1;
    if (isBlankRange(model, range)) return [];
    if (!withinString && (isInString(model, range.start) || isInString(model, range.end))) return [];
    if (!model.tokenization.isCheapToTokenize(firstLine)) return [];

    let secondLine = firstLine + 1;
    while (secondLine <= lastLine && isBlank(model.getLineContent(secondLine))) secondLine++;

    const languages = singleLanguageService(config.language);
    const goodIndentWidth = (virtualModel: IVirtualModel, lineNumber: number): number | null => {
        const indent = getGoodIndentForLine(
            config.autoIndent,
            virtualModel,
            model.getLanguageId(),
            lineNumber,
            indentConverter(config),
            languages,
        );
        return indent === null ? null : indentWidth(indent, tabSize);
    };

    const edits: ITextEdit[] = [];
    let firstLineText = model.getLineContent(firstLine);
    if (isBlank(firstLineText.slice(0, range.start.character))) {
        const current = getLeadingWhitespace(firstLineText);
        const width = goodIndentWidth(model, firstLine);
        if (width !== null && width !== indentWidth(current, tabSize)) {
            const indent = indentOfWidth(width, config);
            edits.push(replaceIndent(firstLine, current, indent));
            firstLineText = indent + firstLineText.slice(current.length);
        } else if (width !== null) {
            // Already in its place and opens nothing: the lines after it are taken to be in theirs.
            const metadata = getIndentMetadata(model, firstLine, languages);
            if (metadata === 0 || metadata === IndentConsts.UNINDENT_MASK) return [];
        }
    }
    if (secondLine > lastLine) return edits;

    const movedModel: IVirtualModel = {
        tokenization: model.tokenization,
        getLineContent: (lineNumber) => (lineNumber === firstLine ? firstLineText : model.getLineContent(lineNumber)),
    };
    const width = goodIndentWidth(movedModel, secondLine);
    if (width === null) return edits;
    const offset = width - indentWidth(getLeadingWhitespace(model.getLineContent(secondLine)), tabSize);
    if (offset === 0) return edits;
    const movedLine = (lineNumber: number): string => {
        const text = model.getLineContent(lineNumber);
        const current = getLeadingWhitespace(text);
        return indentOfWidth(Math.max(0, indentWidth(current, tabSize) + offset), config) + text.slice(current.length);
    };
    // One edit for all the lines but the last: each edit is a round of all the content listeners, seconds on a long
    // paste. The last line has the caret, which an edit of the indentation alone keeps at its text.
    if (secondLine < lastLine) {
        const lines: string[] = [];
        for (let lineNumber = secondLine; lineNumber < lastLine; lineNumber++) lines.push(movedLine(lineNumber));
        const end = model.getLineLength(lastLine - 1);
        edits.push(createTextEdit(createRange(secondLine - 1, 0, lastLine - 2, end), lines.join("\n")));
    }
    edits.push(
        replaceIndent(
            lastLine,
            getLeadingWhitespace(model.getLineContent(lastLine)),
            getLeadingWhitespace(movedLine(lastLine)),
        ),
    );
    return edits;
}

function replaceIndent(lineNumber: number, current: string, indent: string): ITextEdit {
    return createTextEdit(createRange(lineNumber - 1, 0, lineNumber - 1, current.length), indent);
}

function isBlank(text: string): boolean {
    return !/\S/.test(text);
}

function isBlankRange(model: ITextModel, { start, end }: IRange): boolean {
    for (let line = start.line; line <= end.line; line++) {
        const text = model.getLineContent(line + 1);
        const from = line === start.line ? start.character : 0;
        if (!isBlank(text.slice(from, line === end.line ? end.character : undefined))) return false;
    }
    return true;
}

/** Upstream `getStandardTokenTypeAtPosition`: a position that is not cheap to tokenize is not known to be in one. */
function isInString({ tokenization }: ITextModel, { line, character }: IPosition): boolean {
    if (!tokenization.isCheapToTokenize(line + 1)) return false;
    tokenization.forceTokenization(line + 1);
    const tokens = tokenization.getLineTokens(line + 1);
    return tokens.getStandardTokenType(tokens.findTokenIndexAtOffset(character)) === StandardTokenType.String;
}
