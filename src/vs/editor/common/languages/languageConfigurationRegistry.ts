/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
//@diode:shim microsoft/vscode@1.127.0 src/vs/editor/common/languages/languageConfigurationRegistry.ts
// Narrow extraction for the vendored auto-indent and electric brackets: the enter and indentation rules and the brackets
// of a language on top of our `IResolvedLanguageConfiguration`. Loading and layering are `iLanguageConfigurationService.ts`.

import { getLeadingWhitespace } from "../../../base/common/strings.ts";
import type { EditorAutoIndentStrategy } from "../config/editorOptions.ts";
import type { ITextModel } from "../model.ts";

import type { EnterAction, IResolvedLanguageConfiguration } from "./languageConfiguration.ts";
import { BracketElectricCharacterSupport } from "./supports/electricCharacter.ts";
import { IndentRulesSupport } from "./supports/indentRules.ts";
import { OnEnterSupport } from "./supports/onEnter.ts";
import { createBracketOrRegExp, RichEditBrackets } from "./supports/richEditBrackets.ts";

export interface ILanguageConfigurationService {
    getLanguageConfiguration(languageId: string): ResolvedLanguageConfiguration;
}

class ResolvedLanguageConfiguration {
    public readonly indentRulesSupport: IndentRulesSupport | null;
    public readonly bracketsNew: { getBracketRegExp(options: { readonly global: true }): RegExp };
    public readonly brackets: RichEditBrackets;
    public readonly electricCharacter: BracketElectricCharacterSupport;
    /** Upstream `CursorConfiguration.electricChars`: the last characters of the closing brackets. */
    public readonly electricChars: ReadonlySet<string>;
    private readonly onEnterSupport: OnEnterSupport;

    public constructor(config: IResolvedLanguageConfiguration) {
        this.indentRulesSupport =
            config.indentationRules === undefined ? null : new IndentRulesSupport(config.indentationRules);
        this.onEnterSupport = new OnEnterSupport({
            // Without brackets of the language the support takes its own default: `()`, `{}`, `[]`.
            brackets: config.brackets === undefined ? undefined : [...config.brackets],
            onEnterRules: [...config.onEnterRules],
        });
        // The language id only tags the brackets: a document has a single language.
        this.brackets = new RichEditBrackets("", config.brackets ?? []);
        this.electricCharacter = new BracketElectricCharacterSupport(this.brackets);
        this.electricChars = new Set(this.electricCharacter.getElectricCharacters());
        const bracketRegExp = createBracketOrRegExp(
            [...(config.brackets ?? []), ...config.colorizedBracketPairs].flat(),
            { global: true },
        );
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

export function getIndentationAtPosition(model: ITextModel, lineNumber: number, column: number): string {
    return getLeadingWhitespace(model.getLineContent(lineNumber)).slice(0, column - 1);
}
