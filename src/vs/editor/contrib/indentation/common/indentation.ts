import { getLeadingWhitespace } from "../../../../base/common/strings.ts";
import { createRange } from "../../../common/core/iRange.ts";
import { createTextEdit, type ITextEdit } from "../../../common/core/iTextEdit.ts";
import {
    type IIndentOptions,
    normalizeIndentation,
    shiftIndent,
    unshiftIndent,
} from "../../../common/core/misc/indentation.ts";
import { StandardTokenType } from "../../../common/encodedTokenAttributes.ts";
import type { IResolvedLanguageConfiguration } from "../../../common/languages/languageConfiguration.ts";
import { singleLanguageService } from "../../../common/languages/languageConfigurationRegistry.ts";
import { ProcessedIndentRulesSupport } from "../../../common/languages/supports/indentationLineProcessor.ts";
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
    while (baseLineNumber <= endLineNumber && rules.shouldIgnore(baseLineNumber)) baseLineNumber++;
    if (baseLineNumber > endLineNumber) return [];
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
