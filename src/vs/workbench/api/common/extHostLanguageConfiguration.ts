import type * as vscode from "vscode";

import { regExpMatchesEmptyString } from "../../../editor/common/core/wordHelper.ts";
import type {
    IAutoClosingPair,
    IIndentationRules,
    ILanguageConfiguration,
    IOnEnterRule,
    IRegExpDefinition,
} from "../../../platform/extensions/common/iLanguageConfiguration.ts";

import type { IVscodeHostContext } from "./vscodeHostContext.ts";
import { DisposableImpl, IndentAction, SyntaxTokenType } from "./vscodeTypes.ts";

/**
 * As upstream: `wordPattern` is set in the subprocess at once for documents and, with `comments`/`brackets`/
 * `autoClosingPairs`/`onEnterRules`/`indentationRules`, goes to the host as a layer over `language-configuration.json`
 * (dispose removes the layer; the word definition follows with the host's `languages.setWordDefinitions`); other
 * sections are accepted and ignored since the core does not support them.
 */
export function createSetLanguageConfiguration(
    ctx: IVscodeHostContext,
): (language: string, configuration: vscode.LanguageConfiguration) => vscode.Disposable {
    let nextHandle = 0;
    return (language, configuration) => {
        const { wordPattern } = configuration;
        // Upstream checks for a truthy value: `wordPattern: undefined` removes the definition.
        if (wordPattern !== undefined && regExpMatchesEmptyString(wordPattern)) {
            throw new Error(
                `Invalid language configuration: wordPattern '${String(wordPattern)}' is not allowed to match the empty string.`,
            );
        }
        ctx.registry.setWordDefinitionFor(language, wordPattern);

        const handle = nextHandle++;
        ctx.rpc.notify("languages.setLanguageConfiguration", {
            handle,
            languageId: language,
            configuration: toWireConfiguration(configuration),
        });
        return new DisposableImpl(() => {
            ctx.rpc.notify("languages.unsetLanguageConfiguration", { handle });
        });
    };
}

/** The host pushes the word of every loaded language, an extension's layer included: the last push wins, as upstream. */
export function acceptWordDefinitions({ rpc, registry }: Pick<IVscodeHostContext, "rpc" | "registry">): void {
    rpc.handleNotification("languages.setWordDefinitions", ({ definitions }) => {
        for (const { languageId, pattern, flags } of definitions) {
            registry.setWordDefinitionFor(languageId, new RegExp(pattern, flags));
        }
    });
}

function toWireConfiguration(configuration: vscode.LanguageConfiguration): ILanguageConfiguration {
    const { comments, brackets, autoClosingPairs, onEnterRules, wordPattern, indentationRules } = configuration;
    return {
        ...(wordPattern === undefined ? {} : { wordPattern: toWireRegExp(wordPattern) }),
        ...(comments === undefined ? {} : { comments }),
        ...(brackets === undefined ? {} : { brackets }),
        ...(autoClosingPairs === undefined ? {} : { autoClosingPairs: autoClosingPairs.map(toWireAutoClosingPair) }),
        ...(onEnterRules === undefined ? {} : { onEnterRules: onEnterRules.map(toWireOnEnterRule) }),
        ...(indentationRules === undefined ? {} : { indentationRules: toWireIndentationRules(indentationRules) }),
    };
}

const WIRE_TOKEN_TYPES = {
    [SyntaxTokenType.Other]: "other",
    [SyntaxTokenType.Comment]: "comment",
    [SyntaxTokenType.String]: "string",
    [SyntaxTokenType.RegEx]: "regex",
} as const;

function toWireAutoClosingPair({ open, close, notIn }: vscode.AutoClosingPair): IAutoClosingPair {
    return { open, close, ...(notIn === undefined ? {} : { notIn: notIn.map((type) => WIRE_TOKEN_TYPES[type]) }) };
}

function toWireRegExp(regex: RegExp): IRegExpDefinition {
    return { pattern: regex.source, flags: regex.flags };
}

/** Upstream `_serializeIndentationRule`. */
function toWireIndentationRules(rules: vscode.IndentationRule): IIndentationRules {
    const { indentNextLinePattern, unIndentedLinePattern } = rules;
    return {
        increaseIndentPattern: toWireRegExp(rules.increaseIndentPattern),
        decreaseIndentPattern: toWireRegExp(rules.decreaseIndentPattern),
        ...(indentNextLinePattern ? { indentNextLinePattern: toWireRegExp(indentNextLinePattern) } : {}),
        ...(unIndentedLinePattern ? { unIndentedLinePattern: toWireRegExp(unIndentedLinePattern) } : {}),
    };
}

const WIRE_INDENT_ACTIONS = {
    [IndentAction.None]: "none",
    [IndentAction.Indent]: "indent",
    [IndentAction.IndentOutdent]: "indentOutdent",
    [IndentAction.Outdent]: "outdent",
} as const;

function toWireOnEnterRule(rule: vscode.OnEnterRule): IOnEnterRule {
    const { beforeText, afterText, previousLineText, action } = rule;
    return {
        beforeText: toWireRegExp(beforeText),
        ...(afterText === undefined ? {} : { afterText: toWireRegExp(afterText) }),
        ...(previousLineText === undefined ? {} : { previousLineText: toWireRegExp(previousLineText) }),
        action: {
            indent: WIRE_INDENT_ACTIONS[action.indentAction],
            ...(action.appendText === undefined ? {} : { appendText: action.appendText }),
            ...(action.removeText === undefined ? {} : { removeText: action.removeText }),
        },
    };
}
