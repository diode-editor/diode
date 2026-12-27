import { assertReturnsDefined } from "../../../base/common/assert.ts";
import { LanguageId } from "../encodedTokenAttributes.ts";
import type { ILanguageIdCodec } from "../languages.ts";
import type { ITextModel } from "../model.ts";
import { LineTokens } from "../tokens/lineTokens.ts";

import type { ITextDocument } from "./iTextDocument.ts";

/** What the adapter needs of `DocumentTokenStore`; lines are 0-based. */
export interface ITextModelTokens {
    getLineTokens(line: number): LineTokens | undefined;
    forceTokenization(line: number): void;
    isCheapToTokenize(line: number): boolean;
}

/** Languages are not encoded by id: metadata always holds 0, decoding returns the document language. */
export function createLanguageIdCodec(document: ITextDocument): ILanguageIdCodec {
    return {
        // Stryker disable next-line ArrowFunction: `undefined` shifted into metadata gives the same 0
        encodeLanguageId: () => LanguageId.Null,
        decodeLanguageId: () => document.languageId,
    };
}

/**
 * Our document as the 1-based model the vendored upstream code reads. Without `tokens` nothing tokenizes the document:
 * as with upstream's null tokenizer, every line is one token of code. A document has a single language, embedded ones
 * are not told apart.
 */
export function createTextModel(document: ITextDocument, tokens: ITextModelTokens | undefined): ITextModel {
    const codec = createLanguageIdCodec(document);
    const getLanguageId = (): string => document.languageId;
    return {
        getLanguageId,
        getLanguageIdAtPosition: getLanguageId,
        getLineCount: () => document.lineCount,
        getLineContent: (lineNumber) => document.getLineContent(lineNumber - 1),
        getLineLength: (lineNumber) => document.getLineLength(lineNumber - 1),
        getLineMaxColumn: (lineNumber) => document.getLineLength(lineNumber - 1) + 1,
        getLineFirstNonWhitespaceColumn: (lineNumber) =>
            firstNonWhitespaceColumn(document.getLineContent(lineNumber - 1)),
        // The store lives as long as the view; after dispose DefaultBackgroundTokenizer stops itself.
        isAttachedToEditor: () => true,
        tokenization: {
            getLanguageId,
            getLanguageIdAtPosition: getLanguageId,
            isCheapToTokenize: (lineNumber) => tokens?.isCheapToTokenize(lineNumber - 1) ?? true,
            forceTokenization: (lineNumber) => {
                tokens?.forceTokenization(lineNumber - 1);
            },
            getLineTokens: (lineNumber) =>
                tokens === undefined
                    ? LineTokens.createEmpty(document.getLineContent(lineNumber - 1), codec)
                    : assertReturnsDefined(tokens.getLineTokens(lineNumber - 1)),
        },
    };
}

/** 1-based column; 0 when there is no non-whitespace (search returns -1). */
function firstNonWhitespaceColumn(text: string): number {
    return text.search(/[^ \t]/) + 1;
}
