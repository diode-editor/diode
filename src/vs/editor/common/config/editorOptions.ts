/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
//@diode:shim microsoft/vscode@1.127.0 src/vs/editor/common/config/editorOptions.ts
// Narrow extraction: the strategy the vendored auto-indent compares by level. The setting itself is declared in
// `workbench/common/configuration/editorConfiguration.ts`.

export const enum EditorAutoIndentStrategy {
    None = 0,
    Keep = 1,
    Brackets = 2,
    Advanced = 3,
    Full = 4,
}

/** `editor.autoIndent` value to strategy, upstream `_autoIndentFromString`. */
export const AUTO_INDENT_STRATEGIES = {
    none: EditorAutoIndentStrategy.None,
    keep: EditorAutoIndentStrategy.Keep,
    brackets: EditorAutoIndentStrategy.Brackets,
    advanced: EditorAutoIndentStrategy.Advanced,
    full: EditorAutoIndentStrategy.Full,
} as const;

export type AutoIndentSetting = keyof typeof AUTO_INDENT_STRATEGIES;
