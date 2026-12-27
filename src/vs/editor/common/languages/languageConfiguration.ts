import type {
    AutoClosingNotIn,
    CharacterPair,
    IAutoClosingPair,
    ICommentRule,
    IIndentationRules,
    ILanguageConfiguration,
    IOnEnterAction,
    IOnEnterRule,
    IRegExpDefinition,
    ISurroundingPair,
} from "../../../platform/extensions/common/iLanguageConfiguration.ts";

/** VS Code default: no pair is auto-closed in the middle of a word. */
export const DEFAULT_AUTO_CLOSE_BEFORE = ";:.,=}])> \n\t";

export interface IResolvedAutoClosingPair {
    readonly open: string;
    readonly close: string;
    readonly notIn: readonly AutoClosingNotIn[];
}

// The names and shapes below are upstream's: the vendored auto-indent imports them from here.
export type { CharacterPair };

export enum IndentAction {
    /** Insert new line and copy the previous line's indentation. */
    None = 0,
    /** Insert new line and indent once (relative to the previous line's indentation). */
    Indent = 1,
    /** Insert two new lines: the first one indented which will hold the cursor, the second one at the same indentation. */
    IndentOutdent = 2,
    /** Insert new line and outdent once (relative to the previous line's indentation). */
    Outdent = 3,
}

export interface EnterAction {
    readonly indentAction: IndentAction;
    readonly appendText?: string;
    readonly removeText?: number;
}

/** {@link EnterAction} with the indentation of the line it applies to. */
export interface CompleteEnterAction {
    readonly indentAction: IndentAction;
    readonly appendText: string;
    readonly removeText: number;
    readonly indentation: string;
}

export interface OnEnterRule {
    readonly beforeText: RegExp;
    readonly afterText?: RegExp;
    readonly previousLineText?: RegExp;
    readonly action: EnterAction;
}

export interface IndentationRule {
    readonly increaseIndentPattern: RegExp;
    readonly decreaseIndentPattern: RegExp;
    readonly indentNextLinePattern?: RegExp;
    readonly unIndentedLinePattern?: RegExp;
}

/** Like VS Code `ICommentsConfiguration`: both forms of `lineComment` come down to the token and a flag. */
export interface IResolvedCommentRule {
    readonly lineComment?: string;
    readonly lineCommentNoIndent?: boolean;
    readonly blockComment?: CharacterPair;
}

/** Like VS Code `ResolvedLanguageConfiguration`: encodings and section inheritance are resolved. */
export interface IResolvedLanguageConfiguration {
    readonly comments: IResolvedCommentRule | undefined;
    /** `undefined`: the language names none; Enter falls back to upstream's default pairs. */
    readonly brackets: readonly CharacterPair[] | undefined;
    /** Count as brackets where strings and comments are cleared of them before the indentation rules look. */
    readonly colorizedBracketPairs: readonly CharacterPair[];
    readonly autoClosingPairs: readonly IResolvedAutoClosingPair[];
    readonly surroundingPairs: readonly CharacterPair[];
    readonly autoCloseBefore: string;
    readonly onEnterRules: readonly OnEnterRule[];
    readonly indentationRules: IndentationRule | undefined;
    /** `undefined`: the language has none, upstream's `getWordDefinition` falls back to the default. */
    readonly wordPattern: RegExp | undefined;
}

export const EMPTY_LANGUAGE_CONFIGURATION: IResolvedLanguageConfiguration = {
    comments: undefined,
    brackets: undefined,
    colorizedBracketPairs: [],
    autoClosingPairs: [],
    surroundingPairs: [],
    autoCloseBefore: DEFAULT_AUTO_CLOSE_BEFORE,
    onEnterRules: [],
    indentationRules: undefined,
    wordPattern: undefined,
};

function isCharacterPair(value: CharacterPair | IAutoClosingPair | ISurroundingPair): value is CharacterPair {
    return Array.isArray(value);
}

/**
 * `Array.isArray` on a typed value narrows to `any[]` and drops the entry types to `any`;
 * the predicate keeps the element type.
 */
function isArrayOf<T>(value: readonly T[] | undefined): value is readonly T[] {
    return Array.isArray(value);
}

function toAutoClosingPair(value: CharacterPair | IAutoClosingPair | null): IResolvedAutoClosingPair | undefined {
    // JSONC without schema validation: reject only null, since reading a field throws on it;
    // the string checks below filter out other junk.
    if (value === null) return undefined;
    const open = isCharacterPair(value) ? value[0] : value.open;
    const close = isCharacterPair(value) ? value[1] : value.close;
    if (typeof open !== "string" || typeof close !== "string" || open.length === 0 || close.length === 0) {
        return undefined;
    }
    const notIn = isCharacterPair(value) ? undefined : value.notIn;
    return { open, close, notIn: Array.isArray(notIn) ? notIn : [] };
}

function toCharacterPair(value: CharacterPair | ISurroundingPair | null | undefined): CharacterPair | undefined {
    if (value === null || value === undefined) return undefined;
    const open = isCharacterPair(value) ? value[0] : value.open;
    const close = isCharacterPair(value) ? value[1] : value.close;
    if (typeof open !== "string" || typeof close !== "string" || open.length === 0 || close.length === 0) {
        return undefined;
    }
    return [open, close];
}

function mapSection<T, R>(value: readonly T[] | undefined, convert: (entry: T) => R | undefined): R[] {
    if (!isArrayOf(value)) return [];
    const result: R[] = [];
    for (const entry of value) {
        const converted = convert(entry);
        if (converted !== undefined) result.push(converted);
    }
    return result;
}

/** Broken entries are silently dropped: one bad pair must not disable the whole language. */
export function resolveLanguageConfiguration(raw: ILanguageConfiguration): IResolvedLanguageConfiguration {
    const comments = resolveComments(raw.comments);

    const brackets = isArrayOf(raw.brackets) ? mapSection(raw.brackets, toCharacterPair) : undefined;

    const autoClosingPairs =
        raw.autoClosingPairs !== undefined
            ? mapSection(raw.autoClosingPairs, toAutoClosingPair)
            : (brackets ?? []).map((pair) => ({ open: pair[0], close: pair[1], notIn: [] as const }));

    const surroundingPairs =
        raw.surroundingPairs !== undefined
            ? mapSection(raw.surroundingPairs, toCharacterPair)
            : autoClosingPairs.map((pair): CharacterPair => [pair.open, pair.close]);

    const autoCloseBefore = typeof raw.autoCloseBefore === "string" ? raw.autoCloseBefore : DEFAULT_AUTO_CLOSE_BEFORE;

    const onEnterRules = mapSection(raw.onEnterRules, toOnEnterRule);

    const wordPattern = toRegExp(raw.wordPattern);

    return {
        comments,
        brackets,
        colorizedBracketPairs: mapSection(raw.colorizedBracketPairs, toCharacterPair),
        autoClosingPairs,
        surroundingPairs,
        autoCloseBefore,
        onEnterRules,
        indentationRules: resolveIndentationRules(raw.indentationRules),
        wordPattern,
    };
}

/** As upstream `_mapIndentationRules`: without either of the two required patterns there are no rules. */
function resolveIndentationRules(raw: IIndentationRules | null | undefined): IndentationRule | undefined {
    if (raw === null || raw === undefined) return undefined;
    const increaseIndentPattern = toRegExp(raw.increaseIndentPattern);
    const decreaseIndentPattern = toRegExp(raw.decreaseIndentPattern);
    if (increaseIndentPattern === undefined || decreaseIndentPattern === undefined) return undefined;
    return {
        increaseIndentPattern,
        decreaseIndentPattern,
        indentNextLinePattern: toRegExp(raw.indentNextLinePattern),
        unIndentedLinePattern: toRegExp(raw.unIndentedLinePattern),
    };
}

function toRegExp(value: string | IRegExpDefinition | null | undefined): RegExp | undefined {
    const definition = typeof value === "string" ? { pattern: value } : value;
    if (typeof definition?.pattern !== "string") return undefined;
    // Stryker disable BlockStatement: an empty catch returns undefined as well
    try {
        return new RegExp(definition.pattern, definition.flags);
    } catch {
        return undefined;
    }
    // Stryker restore BlockStatement
}

const INDENT_ACTIONS = new Map<unknown, IndentAction>([
    ["none", IndentAction.None],
    ["indent", IndentAction.Indent],
    ["indentOutdent", IndentAction.IndentOutdent],
    ["outdent", IndentAction.Outdent],
]);

/** As upstream `_extractValidOnEnterRules`: a broken `beforeText` or `indent` drops the rule, a broken optional regex only itself. */
function toOnEnterRule(rule: IOnEnterRule | null): OnEnterRule | undefined {
    if (rule === null) return undefined;
    const action = rule.action as IOnEnterAction | null | undefined;
    if (typeof action !== "object" || action === null) return undefined;
    const indentAction = INDENT_ACTIONS.get(action.indent);
    if (indentAction === undefined) return undefined;
    const beforeText = toRegExp(rule.beforeText);
    if (beforeText === undefined) return undefined;
    return {
        beforeText,
        afterText: toRegExp(rule.afterText),
        previousLineText: toRegExp(rule.previousLineText),
        action: {
            indentAction,
            ...(typeof action.appendText === "string" ? { appendText: action.appendText } : {}),
            ...(typeof action.removeText === "number" ? { removeText: action.removeText } : {}),
        },
    };
}

function resolveComments(raw: ICommentRule | null | undefined): IResolvedCommentRule | undefined {
    if (raw === null || raw === undefined) return undefined;
    const rule = typeof raw.lineComment === "string" ? { comment: raw.lineComment } : raw.lineComment;
    const lineComment = typeof rule?.comment === "string" && rule.comment.length > 0 ? rule.comment : undefined;
    const blockComment = toCharacterPair(raw.blockComment);
    if (lineComment === undefined && blockComment === undefined) return undefined;
    return { lineComment, lineCommentNoIndent: rule?.noIndent, blockComment };
}
