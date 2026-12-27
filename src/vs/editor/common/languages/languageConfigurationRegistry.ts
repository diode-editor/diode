/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
//@diode:shim microsoft/vscode@1.127.0 src/vs/editor/common/languages/languageConfigurationRegistry.ts
// Narrow extraction for the vendored auto-indent: the enter and indentation rules of a language on top of our
// `IResolvedLanguageConfiguration`. Loading and layering are `iLanguageConfigurationService.ts`.

import { escapeRegExpCharacters, getLeadingWhitespace } from "../../../base/common/strings.ts";
import type { EditorAutoIndentStrategy } from "../config/editorOptions.ts";
import type { ITextModel } from "../model.ts";

import type { CharacterPair, EnterAction, IResolvedLanguageConfiguration } from "./languageConfiguration.ts";
import { IndentRulesSupport } from "./supports/indentRules.ts";
import { OnEnterSupport } from "./supports/onEnter.ts";

export interface ILanguageConfigurationService {
    getLanguageConfiguration(languageId: string): ResolvedLanguageConfiguration;
}

class ResolvedLanguageConfiguration {
    public readonly indentRulesSupport: IndentRulesSupport | null;
    public readonly bracketsNew: { getBracketRegExp(options: { readonly global: true }): RegExp };
    private readonly onEnterSupport: OnEnterSupport;

    public constructor(config: IResolvedLanguageConfiguration) {
        this.indentRulesSupport =
            config.indentationRules === undefined ? null : new IndentRulesSupport(config.indentationRules);
        this.onEnterSupport = new OnEnterSupport({
            // Without brackets of the language the support takes its own default: `()`, `{}`, `[]`.
            brackets: config.brackets === undefined ? undefined : [...config.brackets],
            onEnterRules: [...config.onEnterRules],
        });
        const bracketRegExp = createBracketOrRegExp([...(config.brackets ?? []), ...config.colorizedBracketPairs]);
        this.bracketsNew = { getBracketRegExp: () => bracketRegExp };
    }

    public onEnter(
        autoIndent: EditorAutoIndentStrategy,
        previousLineText: string,
        beforeEnterText: string,
        afterEnterText: string,
    ): EnterAction | null {
        return this.onEnterSupport.onEnter(autoIndent, previousLineText, beforeEnterText, afterEnterText);
    }
}

/** Expanding a configuration compiles regexes; it is immutable, so once per object is enough. */
const services = new WeakMap<IResolvedLanguageConfiguration, ILanguageConfigurationService>();

/** A document has a single language: whatever id is asked for, the rules are of `config`. */
export function singleLanguageService(config: IResolvedLanguageConfiguration): ILanguageConfigurationService {
    let service = services.get(config);
    if (service === undefined) {
        const resolved = new ResolvedLanguageConfiguration(config);
        service = { getLanguageConfiguration: () => resolved };
        services.set(config, service);
    }
    return service;
}

/** Upstream `createBracketOrRegExp` of `supports/richEditBrackets.ts` over both ends of every pair. */
function createBracketOrRegExp(pairs: readonly CharacterPair[]): RegExp {
    const pieces = pairs.flat().map((bracket) => {
        const escaped = escapeRegExpCharacters(bracket);
        return /^[\w ]+$/.test(bracket) ? `\\b${escaped}\\b` : escaped;
    });
    return new RegExp(`(${pieces.join(")|(")})`, "gi");
}

export function getIndentationAtPosition(model: ITextModel, lineNumber: number, column: number): string {
    return getLeadingWhitespace(model.getLineContent(lineNumber)).slice(0, column - 1);
}
